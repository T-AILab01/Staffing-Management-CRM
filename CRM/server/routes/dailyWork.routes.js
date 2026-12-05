const express = require('express');
const fs = require('fs');
const asyncHandler = require('../utils/asyncHandler');
const { DailyWork } = require('../models/DailyWork');
const { User } = require('../models/User');
const { requirePermission } = require('../middleware/permissions');
const { assertRecordScope, scopeFilter } = require('../middleware/scope');
const { parsePagination, paginationMeta, sanitizeSort } = require('../utils/helpers');
const { parseDateOnly, formatDateOnly, dateRangeQuery, periodRange } = require('../utils/dates');
const { badRequest, notFound, conflict, forbidden } = require('../utils/errors');
const { audit } = require('../services/auditService');
const { notifyMany, teamLeaderIds, adminIds } = require('../services/notifyService');
const { evidenceUpload, resolveStoredFile, removeStoredFile, safeOriginalName, fileMeta } = require('../middleware/upload');
const config = require('../config/env');

const router = express.Router();
const scopeOptions = { ownerFields: ['employee'], teamField: 'team' };
const EDITABLE_STATUSES = ['draft', 'correction_requested'];
const EVIDENCE_EDITABLE_STATUSES = ['draft', 'submitted', 'under_review', 'correction_requested', 'rejected'];

const validateCounts = (body) => {
  const company = Number(body.companyApplications ?? 0);
  const easy = Number(body.easyApplyApplications ?? 0);
  if (!Number.isInteger(company) || company < 0 || company > 100000) {
    throw badRequest('companyApplications must be a non-negative integer');
  }
  if (!Number.isInteger(easy) || easy < 0 || easy > 100000) {
    throw badRequest('easyApplyApplications must be a non-negative integer');
  }
  return { company, easy };
};

const logHistory = (doc, req, action, { fromStatus, toStatus, comment } = {}) => {
  doc.history.push({
    at: new Date(), by: req.user._id, byName: req.user.name, action, fromStatus, toStatus, comment,
  });
};

const loadScoped = async (req, id) => {
  const doc = await DailyWork.findById(id);
  if (!doc) throw notFound('Daily work entry not found');
  assertRecordScope(req, doc, req.permScope, scopeOptions);
  return doc;
};

router.get('/', requirePermission('dailyWork', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  const scope = scopeFilter(req, req.permScope, scopeOptions);
  if (scope.$or) filter.$or = scope.$or;
  else Object.assign(filter, scope);

  if (req.query.from || req.query.to) {
    const range = dateRangeQuery('workDate', parseDateOnly(req.query.from), parseDateOnly(req.query.to));
    if (range.workDate) filter.workDate = range.workDate;
  }
  if (req.query.status) filter.status = String(req.query.status);
  if (req.query.employee) filter.employee = String(req.query.employee);
  if (req.query.team) filter.team = String(req.query.team);

  const sort = sanitizeSort(req.query.sort, ['workDate', 'status', 'totalApplications', 'createdAt'], '-workDate');
  const [items, total] = await Promise.all([
    DailyWork.find(filter)
      .populate('employee', 'name email role employeeCode')
      .populate('reviewedBy', 'name')
      .sort(sort).skip(skip).limit(limit).lean(),
    DailyWork.countDocuments(filter),
  ]);
  res.json({ items, pagination: paginationMeta({ page, limit, total }) });
}));

router.get('/summary', requirePermission('dailyWork', 'view'), asyncHandler(async (req, res) => {
  const now = new Date();
  const period = ['daily', 'weekly', 'monthly'].includes(req.query.period) ? req.query.period : 'monthly';
  const range = periodRange(period, req.query.date ? parseDateOnly(req.query.date) : now);
  const filter = { workDate: { $gte: range.from, $lte: range.to } };
  const scope = scopeFilter(req, req.permScope, scopeOptions);
  if (scope.$or) filter.$or = scope.$or;
  else Object.assign(filter, scope);
  if (req.query.employee) filter.employee = String(req.query.employee);

  const docs = await DailyWork.find(filter).select('status companyApplications easyApplyApplications totalApplications workDate employee').lean();
  const counts = docs.reduce((acc, doc) => {
    acc[doc.status] = (acc[doc.status] || 0) + 1;
    return acc;
  }, {});
  const totals = docs.reduce((acc, doc) => {
    acc.company += doc.companyApplications;
    acc.easyApply += doc.easyApplyApplications;
    acc.total += doc.totalApplications;
    if (doc.status === 'approved') acc.approved += doc.totalApplications;
    return acc;
  }, { company: 0, easyApply: 0, total: 0, approved: 0 });

  res.json({
    period,
    range: { from: formatDateOnly(range.from), to: formatDateOnly(range.to) },
    counts,
    totals,
    entries: docs.length,
  });
}));

router.get('/my-history', requirePermission('dailyWork', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { employee: req.user._id };
  if (req.query.from || req.query.to) {
    filter.workDate = {};
    if (req.query.from) filter.workDate.$gte = parseDateOnly(req.query.from);
    if (req.query.to) filter.workDate.$lte = parseDateOnly(req.query.to);
  }
  const sort = sanitizeSort(req.query.sort, ['workDate', 'status', 'totalApplications'], '-workDate');
  const [items, total] = await Promise.all([
    DailyWork.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    DailyWork.countDocuments(filter),
  ]);
  res.json({ items, pagination: paginationMeta({ page, limit, total }) });
}));

router.get('/:id', requirePermission('dailyWork', 'view'), asyncHandler(async (req, res) => {
  const doc = await DailyWork.findById(req.params.id)
    .populate('employee', 'name email role employeeCode team')
    .populate('reviewedBy', 'name')
    .populate('history.by', 'name')
    .lean();
  if (!doc) throw notFound('Daily work entry not found');
  assertRecordScope(req, doc, req.permScope, scopeOptions);
  res.json({ item: doc });
}));

router.post('/', requirePermission('dailyWork', 'create'), asyncHandler(async (req, res) => {
  const workDate = parseDateOnly(req.body.workDate || formatDateOnly(new Date()));
  if (!workDate) throw badRequest('workDate must be a valid date (YYYY-MM-DD)');
  const { company, easy } = validateCounts(req.body);

  let employeeId = req.user._id;
  if (req.body.employee && String(req.body.employee) !== String(req.user._id)) {
    if (req.permScope !== 'all') throw forbidden('You can only submit your own daily work');
    employeeId = req.body.employee;
  }
  const employee = await User.findById(employeeId).select('name team role isActive').lean();
  if (!employee || !employee.isActive) throw badRequest('Employee not found or inactive');

  const duplicate = await DailyWork.findOne({ employee: employeeId, workDate }).lean();
  if (duplicate) throw conflict('A daily work entry already exists for this employee and date');

  const submit = req.body.submit === true || req.body.status === 'submitted';
  const doc = new DailyWork({
    employee: employeeId,
    workDate,
    companyApplications: company,
    easyApplyApplications: easy,
    notes: req.body.notes,
    status: submit ? 'submitted' : 'draft',
    submittedAt: submit ? new Date() : null,
    team: employee.team || req.user.team || null,
  });
  logHistory(doc, req, submit ? 'submitted' : 'created', { toStatus: doc.status, comment: req.body.notes });
  await doc.save();

  if (submit) {
    const [leaders, admins] = await Promise.all([teamLeaderIds(doc.team), adminIds()]);
    await notifyMany([...leaders, ...admins], {
      title: 'Daily work submitted',
      message: `${employee.name} submitted ${doc.totalApplications} applications for ${formatDateOnly(workDate)}`,
      type: 'info',
      link: '#/reviews',
    });
  }
  await audit(req, { action: 'create', module: 'dailyWork', entityId: doc._id, description: `Created daily work for ${formatDateOnly(workDate)} (${doc.totalApplications} applications)` });
  res.status(201).json({ item: doc });
}));

router.put('/:id', requirePermission('dailyWork', 'edit'), asyncHandler(async (req, res) => {
  const doc = await loadScoped(req, req.params.id);
  const isOwner = String(doc.employee) === String(req.user._id);
  if (req.permScope !== 'all') {
    if (!isOwner) throw forbidden('Only the employee can edit their daily work entry');
    if (!EDITABLE_STATUSES.includes(doc.status)) {
      throw badRequest('Only draft or correction-requested entries can be edited');
    }
  }

  if (req.body.workDate !== undefined) {
    const workDate = parseDateOnly(req.body.workDate);
    if (!workDate) throw badRequest('Invalid work date');
    if (String(workDate) !== String(doc.workDate)) {
      const duplicate = await DailyWork.findOne({ employee: doc.employee, workDate, _id: { $ne: doc._id } }).lean();
      if (duplicate) throw conflict('A daily work entry already exists for this employee and date');
      doc.workDate = workDate;
    }
  }
  if (req.body.companyApplications !== undefined || req.body.easyApplyApplications !== undefined) {
    const { company, easy } = validateCounts({
      companyApplications: req.body.companyApplications ?? doc.companyApplications,
      easyApplyApplications: req.body.easyApplyApplications ?? doc.easyApplyApplications,
    });
    doc.companyApplications = company;
    doc.easyApplyApplications = easy;
  }
  if (req.body.notes !== undefined) doc.notes = req.body.notes;

  logHistory(doc, req, 'updated', { fromStatus: doc.status, toStatus: doc.status, comment: req.body.changeNote });
  await doc.save();
  await audit(req, { action: 'update', module: 'dailyWork', entityId: doc._id, description: 'Updated daily work entry' });
  res.json({ item: doc });
}));

router.post('/:id/submit', requirePermission('dailyWork', 'edit'), asyncHandler(async (req, res) => {
  const doc = await loadScoped(req, req.params.id);
  if (String(doc.employee) !== String(req.user._id) && req.permScope !== 'all') {
    throw forbidden('Only the employee can submit this entry');
  }
  if (!EDITABLE_STATUSES.includes(doc.status)) throw badRequest('This entry cannot be submitted in its current status');
  const duplicate = await DailyWork.findOne({ employee: doc.employee, workDate: doc.workDate, _id: { $ne: doc._id } }).lean();
  if (duplicate) throw conflict('Another entry already exists for this date');

  const fromStatus = doc.status;
  doc.status = 'submitted';
  doc.submittedAt = new Date();
  doc.correctionReason = undefined;
  logHistory(doc, req, 'submitted', { fromStatus, toStatus: 'submitted', comment: req.body.comment });
  await doc.save();

  const [leaders, admins] = await Promise.all([teamLeaderIds(doc.team), adminIds()]);
  await notifyMany([...leaders, ...admins], {
    title: 'Daily work submitted',
    message: `${doc.totalApplications} applications submitted for ${formatDateOnly(doc.workDate)}`,
    type: 'info',
    link: '#/reviews',
  });
  await audit(req, { action: 'update', module: 'dailyWork', entityId: doc._id, description: 'Submitted daily work for review' });
  res.json({ item: doc });
}));

router.post('/:id/evidence', requirePermission('dailyWork', 'upload'), evidenceUpload, asyncHandler(async (req, res) => {
  const doc = await loadScoped(req, req.params.id);
  const isOwner = String(doc.employee) === String(req.user._id);
  if (req.permScope !== 'all' && !isOwner) throw forbidden('You can only attach evidence to your own entry');
  if (req.permScope !== 'all') {
    if (!EVIDENCE_EDITABLE_STATUSES.includes(doc.status)) {
      throw badRequest('Evidence cannot be added to an approved entry');
    }
  }

  const kind = req.file ? 'file' : (req.body.url ? 'url' : 'note');
  if (kind === 'note' && !req.body.note) {
    throw badRequest('Provide a file, note or reference URL');
  }
  if (kind === 'url' && !/^https?:\/\//i.test(String(req.body.url))) {
    if (req.file) removeStoredFile(config.evidenceDir, req.file.filename);
    throw badRequest('Reference URL must start with http:// or https://');
  }

  const evidence = {
    kind,
    note: req.body.note,
    url: kind === 'url' ? req.body.url : undefined,
    uploadedBy: req.user._id,
    uploadedAt: new Date(),
  };
  if (req.file) Object.assign(evidence, fileMeta(req.file));

  doc.evidence.push(evidence);
  logHistory(doc, req, 'evidence_added', { fromStatus: doc.status, toStatus: doc.status, comment: req.body.note });
  await doc.save();
  await audit(req, { action: 'upload', module: 'dailyWork', entityId: doc._id, description: 'Attached evidence to daily work entry' });
  res.status(201).json({ item: doc });
}));

router.get('/:id/evidence/:evidenceId/download', requirePermission('dailyWork', 'download'), asyncHandler(async (req, res) => {
  const doc = await DailyWork.findById(req.params.id).select('employee team evidence');
  if (!doc) throw notFound('Daily work entry not found');
  assertRecordScope(req, doc, req.permScope, scopeOptions);
  const evidence = doc.evidence.id(req.params.evidenceId);
  if (!evidence || !evidence.storedName) throw notFound('Evidence file not found');

  const fullPath = resolveStoredFile(config.evidenceDir, evidence.storedName);
  if (!fullPath) throw notFound('Evidence file is no longer available');

  await audit(req, { action: 'download', module: 'dailyWork', entityId: doc._id, description: 'Downloaded daily work evidence', meta: { evidenceId: evidence._id } });
  res.setHeader('Content-Type', evidence.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${safeOriginalName(evidence.originalName)}"`);
  fs.createReadStream(fullPath).pipe(res);
}));

router.delete('/:id/evidence/:evidenceId', requirePermission('dailyWork', 'edit'), asyncHandler(async (req, res) => {
  const doc = await loadScoped(req, req.params.id);
  if (req.permScope !== 'all' && String(doc.employee) !== String(req.user._id)) {
    throw forbidden('You can only remove your own evidence');
  }
  if (req.permScope !== 'all' && !EVIDENCE_EDITABLE_STATUSES.includes(doc.status)) {
    throw badRequest('Evidence cannot be removed from this entry');
  }
  const evidence = doc.evidence.id(req.params.evidenceId);
  if (!evidence) throw notFound('Evidence not found');
  if (evidence.storedName) removeStoredFile(config.evidenceDir, evidence.storedName);
  evidence.deleteOne();
  logHistory(doc, req, 'evidence_removed', { fromStatus: doc.status, toStatus: doc.status });
  await doc.save();
  await audit(req, { action: 'delete', module: 'dailyWork', entityId: doc._id, description: 'Removed daily work evidence' });
  res.json({ ok: true });
}));

router.delete('/:id', requirePermission('dailyWork', 'delete'), asyncHandler(async (req, res) => {
  const doc = await loadScoped(req, req.params.id);
  if (req.permScope !== 'all' && String(doc.employee) !== String(req.user._id)) {
    throw forbidden('You can only delete your own draft entries');
  }
  if (req.permScope !== 'all' && !['draft', 'correction_requested'].includes(doc.status)) {
    throw badRequest('Only draft or correction-requested entries can be deleted');
  }
  doc.evidence.forEach((item) => {
    if (item.storedName) removeStoredFile(config.evidenceDir, item.storedName);
  });
  await doc.deleteOne();
  await audit(req, { action: 'delete', module: 'dailyWork', entityId: doc._id, description: 'Deleted daily work entry' });
  res.json({ ok: true });
}));

module.exports = router;
