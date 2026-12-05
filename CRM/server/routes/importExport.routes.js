const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const asyncHandler = require('../utils/asyncHandler');
const config = require('../config/env');
const { requirePermission } = require('../middleware/permissions');
const { getScope } = require('../services/permissionService');
const { SCOPE_RANK, ROLES } = require('../config/constants');
const { sendWorkbook, readWorkbook, sheetToRows, parseDateCell, parseNumberCell } = require('../utils/excel');
const { badRequest, forbidden } = require('../utils/errors');
const { audit } = require('../services/auditService');
const { formatDateOnly, parseDateOnly } = require('../utils/dates');
const { User } = require('../models/User');
const { Team } = require('../models/Team');
const { Candidate } = require('../models/Candidate');
const { Client } = require('../models/Client');
const { Job } = require('../models/Job');
const { Attendance } = require('../models/Attendance');
const { DailyWork } = require('../models/DailyWork');

const router = express.Router();

const excelUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 1 },
  fileFilter: (req, file, cb) => {
    const allowed = [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'application/octet-stream',
    ];
    if (!allowed.includes(file.mimetype) && !/\.xlsx$/i.test(file.originalname)) {
      return cb(badRequest('Only .xlsx Excel files are supported'));
    }
    return cb(null, true);
  },
}).single('file');

const lowestScope = (...scopes) => {
  const filtered = scopes.filter((s) => s && s !== 'none');
  if (!filtered.length) return null;
  return filtered.reduce((lowest, scope) => (SCOPE_RANK[scope] < SCOPE_RANK[lowest] ? scope : lowest));
};

const requireModule = (req, moduleKey, action) => {
  const scope = getScope(req.permissions, moduleKey, action);
  if (scope === 'none') throw forbidden(`You do not have ${action} access to ${moduleKey}`);
  return scope;
};

const setScope = (req, moduleKey, action, importScope) => {
  const moduleScope = requireModule(req, moduleKey, action);
  const scope = lowestScope(moduleScope, importScope);
  if (!scope) throw forbidden();
  req.permScope = scope;
  return scope;
};

const teamScopeIds = (req) => (req.teamIds || []).map(String);

const entityScope = (req, ownerFields) => {
  if (req.permScope === 'all') return {};
  if (req.permScope === 'team') return { team: { $in: req.teamIds || [] } };
  return { $or: ownerFields.map((field) => ({ [field]: req.user._id })) };
};

const entityScopes = {
  employees: (req) => {
    if (req.permScope === 'all') return { isActive: true };
    if (req.permScope === 'team') return { isActive: true, team: { $in: req.teamIds || [] } };
    return { _id: req.user._id };
  },
  candidates: (req) => entityScope(req, ['owner', 'createdBy']),
  clients: (req) => entityScope(req, ['owner', 'createdBy']),
  jobs: (req) => entityScope(req, ['recruiter', 'createdBy']),
  attendance: (req) => {
    if (req.permScope === 'all') return {};
    if (req.permScope === 'team') return { team: { $in: req.teamIds || [] } };
    return { employee: req.user._id };
  },
  dailyWork: (req) => {
    if (req.permScope === 'all') return {};
    if (req.permScope === 'team') return { team: { $in: req.teamIds || [] } };
    return { employee: req.user._id };
  },
};

const templates = {
  employees: {
    label: 'Employees',
    columns: ['Name', 'Email', 'Password', 'Role', 'Designation', 'Phone', 'Employee Code', 'Team Code', 'Joined At'],
    widths: [24, 30, 18, 14, 20, 18, 16, 14, 14],
  },
  candidates: {
    label: 'Candidates',
    columns: ['First Name', 'Last Name', 'Email', 'Phone', 'Location', 'Current Company', 'Experience Years', 'Skills', 'Source', 'Status', 'Notes'],
    widths: [18, 18, 30, 16, 18, 22, 16, 30, 14, 12, 30],
  },
  clients: {
    label: 'Clients',
    columns: ['Name', 'Company', 'Email', 'Phone', 'Industry', 'Location', 'Website', 'Status', 'Notes'],
    widths: [24, 24, 28, 16, 18, 18, 26, 12, 30],
  },
  jobs: {
    label: 'Jobs',
    columns: ['Title', 'Client', 'Location', 'Employment Type', 'Salary Min', 'Salary Max', 'Currency', 'Positions', 'Status', 'Closing Date', 'Skills'],
    widths: [28, 24, 18, 16, 12, 12, 10, 10, 12, 14, 30],
  },
  attendance: {
    label: 'Attendance',
    columns: ['Employee Email', 'Date', 'Status', 'Check In', 'Check Out', 'Notes'],
    widths: [30, 14, 14, 20, 20, 30],
  },
  dailyWork: {
    label: 'Daily Work',
    columns: ['Employee Email', 'Date', 'Company Applications', 'Easy Apply Applications', 'Notes', 'Status'],
    widths: [30, 14, 20, 22, 30, 14],
  },
};

const entityModules = {
  employees: { module: 'employees', create: 'create', view: 'view', exportAction: 'export' },
  candidates: { module: 'candidates', create: 'create', view: 'view' },
  clients: { module: 'clients', create: 'create', view: 'view' },
  jobs: { module: 'jobs', create: 'create', view: 'view' },
  attendance: { module: 'attendance', create: 'create', view: 'view' },
  dailyWork: { module: 'dailyWork', create: 'create', view: 'view' },
};

router.get('/templates/:entity', requirePermission('importExport', 'import'), asyncHandler(async (req, res) => {
  const template = templates[req.params.entity];
  if (!template) throw badRequest('Unknown import template');
  const scope = req.permScope;
  setScope(req, entityModules[req.params.entity].module, entityModules[req.params.entity].create, scope);
  await sendWorkbook(res, `${req.params.entity}-import-template.xlsx`, [{
    name: template.label,
    columns: template.columns.map((header, i) => ({ header, key: header, width: template.widths[i] })),
    rows: [],
  }]);
}));

router.get('/export/:entity', requirePermission('importExport', 'export'), asyncHandler(async (req, res) => {
  const entity = req.params.entity;
  const template = templates[entity];
  if (!template) throw badRequest('Unknown export entity');
  const moduleScope = requireModule(req, entityModules[entity].module, 'view');
  req.permScope = lowestScope(moduleScope, req.permScope);
  if (!req.permScope) throw forbidden();

  let columns;
  let rows;
  if (entity === 'employees') {
    const users = await User.find(entityScopes.employees(req)).select('-passwordHash').populate('team', 'name code').sort('name').lean();
    columns = [
      { header: 'Employee Code', key: 'code', width: 16 },
      { header: 'Name', key: 'name', width: 26 },
      { header: 'Email', key: 'email', width: 30 },
      { header: 'Role', key: 'role', width: 14 },
      { header: 'Designation', key: 'designation', width: 22 },
      { header: 'Phone', key: 'phone', width: 16 },
      { header: 'Team', key: 'team', width: 18 },
      { header: 'Joined At', key: 'joinedAt', width: 14 },
      { header: 'Active', key: 'active', width: 10 },
    ];
    rows = users.map((u) => ({
      code: u.employeeCode || '',
      name: u.name,
      email: u.email,
      role: u.role,
      designation: u.designation || '',
      phone: u.phone || '',
      team: u.team ? u.team.name : '',
      joinedAt: u.joinedAt ? formatDateOnly(u.joinedAt) : '',
      active: u.isActive ? 'Yes' : 'No',
    }));
  } else if (entity === 'candidates') {
    const items = await Candidate.find(entityScopes.candidates(req)).populate('owner', 'name').populate('team', 'name').sort('firstName').lean();
    columns = [
      { header: 'First Name', key: 'firstName', width: 18 },
      { header: 'Last Name', key: 'lastName', width: 18 },
      { header: 'Email', key: 'email', width: 30 },
      { header: 'Phone', key: 'phone', width: 16 },
      { header: 'Location', key: 'location', width: 20 },
      { header: 'Current Company', key: 'currentCompany', width: 24 },
      { header: 'Experience Years', key: 'experienceYears', width: 16 },
      { header: 'Skills', key: 'skills', width: 30 },
      { header: 'Source', key: 'source', width: 14 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Owner', key: 'owner', width: 20 },
      { header: 'Team', key: 'team', width: 16 },
    ];
    rows = items.map((c) => ({
      firstName: c.firstName,
      lastName: c.lastName,
      email: c.email,
      phone: c.phone || '',
      location: c.location || '',
      currentCompany: c.currentCompany || '',
      experienceYears: c.experienceYears || 0,
      skills: (c.skills || []).join(', '),
      source: c.source,
      status: c.status,
      owner: c.owner ? c.owner.name : '',
      team: c.team ? c.team.name : '',
    }));
  } else if (entity === 'clients') {
    const items = await Client.find(entityScopes.clients(req)).populate('owner', 'name').sort('name').lean();
    columns = [
      { header: 'Name', key: 'name', width: 26 },
      { header: 'Company', key: 'company', width: 26 },
      { header: 'Email', key: 'email', width: 30 },
      { header: 'Phone', key: 'phone', width: 16 },
      { header: 'Industry', key: 'industry', width: 20 },
      { header: 'Location', key: 'location', width: 20 },
      { header: 'Website', key: 'website', width: 28 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Owner', key: 'owner', width: 20 },
    ];
    rows = items.map((c) => ({
      name: c.name, company: c.company || '', email: c.email || '', phone: c.phone || '',
      industry: c.industry || '', location: c.location || '', website: c.website || '',
      status: c.status, owner: c.owner ? c.owner.name : '',
    }));
  } else if (entity === 'jobs') {
    const items = await Job.find(entityScopes.jobs(req)).populate('client', 'name').sort('-createdAt').lean();
    columns = [
      { header: 'Title', key: 'title', width: 30 },
      { header: 'Client', key: 'client', width: 24 },
      { header: 'Location', key: 'location', width: 20 },
      { header: 'Employment Type', key: 'employmentType', width: 16 },
      { header: 'Salary Min', key: 'salaryMin', width: 12 },
      { header: 'Salary Max', key: 'salaryMax', width: 12 },
      { header: 'Currency', key: 'currency', width: 10 },
      { header: 'Positions', key: 'positions', width: 10 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Closing Date', key: 'closingDate', width: 14 },
      { header: 'Skills', key: 'skills', width: 30 },
    ];
    rows = items.map((j) => ({
      title: j.title, client: j.client ? j.client.name : '', location: j.location || '',
      employmentType: j.employmentType, salaryMin: j.salaryMin || '', salaryMax: j.salaryMax || '',
      currency: j.currency || '', positions: j.positions || 1, status: j.status,
      closingDate: j.closingDate ? formatDateOnly(j.closingDate) : '', skills: (j.skills || []).join(', '),
    }));
  } else if (entity === 'attendance') {
    const items = await Attendance.find(entityScopes.attendance(req)).populate('employee', 'name email').sort('-workDate').limit(5000).lean();
    columns = [
      { header: 'Employee Email', key: 'email', width: 30 },
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Check In', key: 'checkIn', width: 22 },
      { header: 'Check Out', key: 'checkOut', width: 22 },
      { header: 'Worked Minutes', key: 'workedMinutes', width: 16 },
      { header: 'Notes', key: 'notes', width: 30 },
    ];
    rows = items.map((a) => ({
      email: a.employee ? a.employee.email : '',
      date: formatDateOnly(a.workDate),
      status: a.status,
      checkIn: a.checkIn ? a.checkIn.toISOString() : '',
      checkOut: a.checkOut ? a.checkOut.toISOString() : '',
      workedMinutes: a.workedMinutes || 0,
      notes: a.notes || '',
    }));
  } else {
    const items = await DailyWork.find(entityScopes.dailyWork(req)).populate('employee', 'name email').sort('-workDate').limit(5000).lean();
    columns = [
      { header: 'Employee Email', key: 'email', width: 30 },
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Company Applications', key: 'company', width: 20 },
      { header: 'Easy Apply Applications', key: 'easyApply', width: 22 },
      { header: 'Total Applications', key: 'total', width: 18 },
      { header: 'Status', key: 'status', width: 22 },
      { header: 'Notes', key: 'notes', width: 30 },
    ];
    rows = items.map((d) => ({
      email: d.employee ? d.employee.email : '',
      date: formatDateOnly(d.workDate),
      company: d.companyApplications,
      easyApply: d.easyApplyApplications,
      total: d.totalApplications,
      status: d.status,
      notes: d.notes || '',
    }));
  }

  await audit(req, { action: 'export', module: 'importExport', entityId: entity, description: `Exported ${entity} data (${rows.length} rows)` });
  await sendWorkbook(res, `${entity}-export-${formatDateOnly(new Date())}.xlsx`, [{ name: template.label, columns, rows }]);
}));

router.post('/import/:entity', requirePermission('importExport', 'import'), excelUpload, asyncHandler(async (req, res) => {
  const entity = req.params.entity;
  if (!templates[entity]) throw badRequest('Unknown import entity');
  if (!req.file) throw badRequest('An Excel file is required');
  const meta = entityModules[entity];
  setScope(req, meta.module, meta.create, req.permScope);

  const workbook = await readWorkbook(req.file.buffer);
  const worksheet = workbook.worksheets[0];
  const { rows } = sheetToRows(worksheet);
  if (!rows.length) throw badRequest('The workbook has no data rows');
  if (rows.length > 2000) throw badRequest('Import is limited to 2000 rows per file');

  const result = { entity, total: rows.length, imported: 0, skipped: 0, errors: [], warnings: [] };
  const teams = await Team.find({}).select('name code').lean();
  const teamByCode = new Map(teams.map((t) => [String(t.code).toUpperCase(), t]));
  const users = await User.find({ isActive: true }).select('name email team role').lean();
  const userByEmail = new Map(users.map((u) => [u.email, u]));

  const withinScopeTeam = (teamId) => req.permScope === 'all'
    || (req.permScope === 'team' && (req.teamIds || []).some((id) => String(id) === String(teamId)));

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const rowNumber = index + 2;
    try {
      if (entity === 'employees') {
        const name = String(row.Name || '').trim();
        const email = String(row.Email || '').toLowerCase().trim();
        const password = String(row.Password || '');
        const role = String(row.Role || 'employee').toLowerCase().trim();
        if (!name || !email || !password) throw badRequest('Name, Email and Password are required');
        if (password.length < 8) throw badRequest('Password must be at least 8 characters');
        if (!['employee', 'hr', 'team_leader', 'admin'].includes(role)) throw badRequest('Invalid role');
        if (req.user.role !== ROLES.ADMIN && role !== ROLES.EMPLOYEE) throw badRequest('Only an Admin can import non-employee roles');
        if (await User.findOne({ email }).lean()) throw badRequest('Email already exists');
        let team = null;
        if (row['Team Code']) {
          team = teamByCode.get(String(row['Team Code']).toUpperCase());
          if (!team) throw badRequest(`Unknown team code: ${row['Team Code']}`);
          if (!withinScopeTeam(team._id)) throw badRequest('Team is outside your scope');
        }
        const employeeCode = row['Employee Code'] ? String(row['Employee Code']).trim() : undefined;
        if (employeeCode && await User.findOne({ employeeCode }).lean()) throw badRequest('Employee code already exists');
        await User.create({
          name, email, role, team: team ? team._id : null,
          designation: row.Designation || undefined,
          phone: row.Phone ? String(row.Phone) : undefined,
          employeeCode,
          joinedAt: parseDateCell(row['Joined At']) || new Date(),
          passwordHash: await bcrypt.hash(password, 12),
          createdBy: req.user._id,
        });
      } else if (entity === 'candidates') {
        const firstName = String(row['First Name'] || '').trim();
        const lastName = String(row['Last Name'] || '').trim();
        const email = String(row.Email || '').toLowerCase().trim();
        if (!firstName || !lastName || !email) throw badRequest('First Name, Last Name and Email are required');
        if (await Candidate.findOne({ email }).lean()) throw badRequest('Candidate email already exists');
        const team = req.user.team || (req.teamIds && req.teamIds[0]) || null;
        await Candidate.create({
          firstName, lastName, email,
          phone: row.Phone ? String(row.Phone) : undefined,
          location: row.Location || undefined,
          currentCompany: row['Current Company'] || undefined,
          experienceYears: parseNumberCell(row['Experience Years']) || 0,
          skills: String(row.Skills || '').split(',').map((s) => s.trim()).filter(Boolean),
          source: ['referral', 'linkedin', 'job_board', 'company_website', 'agency', 'walk_in', 'other'].includes(String(row.Source || '').toLowerCase())
            ? String(row.Source).toLowerCase() : 'other',
          status: ['active', 'inactive', 'placed', 'blacklisted'].includes(String(row.Status || '').toLowerCase())
            ? String(row.Status).toLowerCase() : 'active',
          notes: row.Notes,
          owner: req.user._id,
          team,
          createdBy: req.user._id,
        });
      } else if (entity === 'clients') {
        const name = String(row.Name || '').trim();
        if (!name) throw badRequest('Client name is required');
        await Client.create({
          name,
          company: row.Company,
          email: row.Email ? String(row.Email).toLowerCase() : undefined,
          phone: row.Phone ? String(row.Phone) : undefined,
          industry: row.Industry,
          location: row.Location,
          website: row.Website,
          status: String(row.Status || 'active').toLowerCase() === 'inactive' ? 'inactive' : 'active',
          notes: row.Notes,
          owner: req.user._id,
          team: req.user.team || (req.teamIds && req.teamIds[0]) || null,
          createdBy: req.user._id,
        });
      } else if (entity === 'jobs') {
        const title = String(row.Title || '').trim();
        if (!title) throw badRequest('Job title is required');
        let client = null;
        if (row.Client) {
          client = await Client.findOne({ $or: [{ name: String(row.Client) }, { company: String(row.Client) }] }).select('_id').lean();
          if (!client) throw badRequest(`Client not found: ${row.Client}`);
        }
        await Job.create({
          title,
          client: client ? client._id : undefined,
          location: row.Location,
          employmentType: ['full_time', 'part_time', 'contract', 'internship', 'remote'].includes(String(row['Employment Type'] || '').toLowerCase())
            ? String(row['Employment Type']).toLowerCase() : 'full_time',
          salaryMin: parseNumberCell(row['Salary Min']),
          salaryMax: parseNumberCell(row['Salary Max']),
          currency: row.Currency ? String(row.Currency).toUpperCase() : 'USD',
          positions: parseNumberCell(row.Positions) || 1,
          status: ['open', 'on_hold', 'closed'].includes(String(row.Status || '').toLowerCase()) ? String(row.Status).toLowerCase() : 'open',
          closingDate: parseDateCell(row['Closing Date']) || undefined,
          skills: String(row.Skills || '').split(',').map((s) => s.trim()).filter(Boolean),
          recruiter: req.user._id,
          team: req.user.team || (req.teamIds && req.teamIds[0]) || null,
          createdBy: req.user._id,
        });
      } else if (entity === 'attendance') {
        const email = String(row['Employee Email'] || '').toLowerCase().trim();
        const date = parseDateCell(row.Date);
        if (!email || !date) throw badRequest('Employee Email and Date are required');
        const employee = userByEmail.get(email);
        if (!employee) throw badRequest(`Employee not found: ${email}`);
        if (!withinScopeTeam(employee.team)) throw badRequest('Employee is outside your scope');
        const resultDate = parseDateOnly(formatDateOnly(date));
        if (await Attendance.findOne({ employee: employee._id, workDate: resultDate }).lean()) throw badRequest('Attendance already exists for this date');
        await Attendance.create({
          employee: employee._id,
          workDate: resultDate,
          status: ['present', 'absent', 'half_day', 'leave', 'wfh', 'late'].includes(String(row.Status || '').toLowerCase())
            ? String(row.Status).toLowerCase() : 'present',
          checkIn: row['Check In'] ? parseDateCell(row['Check In']) : null,
          checkOut: row['Check Out'] ? parseDateCell(row['Check Out']) : null,
          notes: row.Notes,
          team: employee.team,
          createdBy: req.user._id,
        });
      } else if (entity === 'dailyWork') {
        const email = String(row['Employee Email'] || '').toLowerCase().trim();
        const date = parseDateCell(row.Date);
        if (!email || !date) throw badRequest('Employee Email and Date are required');
        const employee = userByEmail.get(email);
        if (!employee) throw badRequest(`Employee not found: ${email}`);
        if (!withinScopeTeam(employee.team)) throw badRequest('Employee is outside your scope');
        const workDate = parseDateOnly(formatDateOnly(date));
        if (await DailyWork.findOne({ employee: employee._id, workDate }).lean()) throw badRequest('Daily work already exists for this date');
        const company = parseNumberCell(row['Company Applications']);
        const easy = parseNumberCell(row['Easy Apply Applications']);
        if (company === undefined || easy === undefined || company < 0 || easy < 0) throw badRequest('Application counts must be non-negative numbers');
        const status = String(row.Status || 'submitted').toLowerCase() === 'draft' ? 'draft' : 'submitted';
        const doc = new DailyWork({
          employee: employee._id,
          workDate,
          companyApplications: company,
          easyApplyApplications: easy,
          notes: row.Notes,
          status,
          submittedAt: status === 'submitted' ? new Date() : null,
          team: employee.team,
          history: [{
            at: new Date(), by: req.user._id, byName: req.user.name,
            action: 'imported', toStatus: status, comment: 'Imported from Excel',
          }],
        });
        await doc.save();
      }
      result.imported += 1;
    } catch (err) {
      result.skipped += 1;
      result.errors.push({ row: rowNumber, message: err.message });
    }
  }

  await audit(req, {
    action: 'import', module: 'importExport', entityId: entity,
    description: `Imported ${entity}: ${result.imported} succeeded, ${result.skipped} skipped`,
    meta: { errors: result.errors.slice(0, 20) },
  });
  res.json(result);
}));

module.exports = router;
