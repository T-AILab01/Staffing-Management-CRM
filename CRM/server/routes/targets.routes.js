const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { WorkTarget } = require('../models/WorkTarget');
const { User } = require('../models/User');
const { Team } = require('../models/Team');
const { requirePermission } = require('../middleware/permissions');
const { refId } = require('../middleware/scope');
const { parsePagination, paginationMeta, sanitizeSort } = require('../utils/helpers');
const { parseDateOnly, formatDateOnly, periodRange } = require('../utils/dates');
const { badRequest, notFound, conflict, forbidden } = require('../utils/errors');
const { audit } = require('../services/auditService');
const { fetchWork, findTargetFor } = require('../services/productivityService');
const { TARGET_PERIODS } = require('../config/constants');

const router = express.Router();

const parseTargetBody = (body) => {
  const scope = body.scope === 'team' ? 'team' : body.scope === 'employee' ? 'employee' : null;
  if (!scope) throw badRequest('Target scope must be employee or team');
  if (!TARGET_PERIODS.includes(body.period)) throw badRequest('Target period must be daily, weekly or monthly');
  const companyTarget = Number(body.companyTarget);
  const easyApplyTarget = Number(body.easyApplyTarget);
  if (!Number.isFinite(companyTarget) || companyTarget < 0 || !Number.isFinite(easyApplyTarget) || easyApplyTarget < 0) {
    throw badRequest('Targets must be non-negative numbers');
  }
  const effectiveFrom = parseDateOnly(body.effectiveFrom || formatDateOnly(new Date()));
  if (!effectiveFrom) throw badRequest('Invalid effectiveFrom date');
  let effectiveTo = null;
  if (body.effectiveTo) {
    effectiveTo = parseDateOnly(body.effectiveTo);
    if (!effectiveTo) throw badRequest('Invalid effectiveTo date');
    if (effectiveTo < effectiveFrom) throw badRequest('effectiveTo cannot be before effectiveFrom');
  }
  return {
    scope,
    period: body.period,
    companyTarget,
    easyApplyTarget,
    effectiveFrom,
    effectiveTo,
    isActive: body.isActive !== false,
    notes: body.notes,
  };
};

const scopeTargetFilter = async (req) => {
  if (req.permScope === 'all') return {};
  if (req.permScope === 'team') {
    const employees = await User.find({ team: { $in: req.teamIds || [] } }).select('_id').lean();
    return {
      $or: [
        { scope: 'team', team: { $in: req.teamIds || [] } },
        { scope: 'employee', employee: { $in: employees.map((e) => e._id) } },
      ],
    };
  }
  return {
    $or: [
      { scope: 'employee', employee: req.user._id },
      { scope: 'team', team: { $in: req.teamIds || [] } },
    ],
  };
};

const assertSubjectInScope = async (req, payload) => {
  if (payload.scope === 'team') {
    if (!payload.team) throw badRequest('Team is required for a team target');
    const team = await Team.findById(payload.team).select('name').lean();
    if (!team) throw badRequest('Selected team does not exist');
    if (req.permScope !== 'all' && !(req.teamIds || []).some((id) => String(id) === String(payload.team))) {
      throw forbidden('You can only manage targets for your team');
    }
    return;
  }
  if (!payload.employee) throw badRequest('Employee is required for an employee target');
  const employee = await User.findById(payload.employee).select('name team role isActive').lean();
  if (!employee) throw badRequest('Selected employee does not exist');
  if (req.permScope === 'own' && String(employee._id) !== String(req.user._id)) {
    throw forbidden('You can only view your own targets');
  }
  if (req.permScope === 'team' && !(req.teamIds || []).some((id) => String(id) === String(employee.team))) {
    throw forbidden('You can only manage targets for your team members');
  }
  payload.team = employee.team || null;
};

const ensureNoOverlap = async (payload, excludeId) => {
  const filter = {
    scope: payload.scope,
    period: payload.period,
    isActive: true,
    effectiveFrom: { $lte: payload.effectiveTo || new Date('9999-12-31') },
  };
  if (payload.scope === 'employee') filter.employee = payload.employee;
  else filter.team = payload.team;
  filter.$or = [{ effectiveTo: null }, { effectiveTo: { $gte: payload.effectiveFrom } }];
  if (excludeId) filter._id = { $ne: excludeId };
  const clash = await WorkTarget.findOne(filter).lean();
  if (clash) {
    throw conflict(`An overlapping ${payload.period} target already exists for this ${payload.scope} (from ${formatDateOnly(clash.effectiveFrom)})`);
  }
};

router.get('/', requirePermission('targets', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const base = await scopeTargetFilter(req);
  const filter = { ...base };
  if (req.query.scope) filter.scope = String(req.query.scope);
  if (req.query.period) filter.period = String(req.query.period);
  if (req.query.active === 'false') filter.isActive = false;
  if (req.query.employee) filter.employee = String(req.query.employee);
  if (req.query.team) filter.team = String(req.query.team);

  const sort = sanitizeSort(req.query.sort, ['effectiveFrom', 'period', 'createdAt'], '-effectiveFrom');
  const [items, total] = await Promise.all([
    WorkTarget.find(filter)
      .populate('employee', 'name email')
      .populate('team', 'name code')
      .populate('createdBy', 'name')
      .sort(sort).skip(skip).limit(limit).lean(),
    WorkTarget.countDocuments(filter),
  ]);
  res.json({ items, pagination: paginationMeta({ page, limit, total }) });
}));

router.get('/progress', requirePermission('targets', 'view'), asyncHandler(async (req, res) => {
  const date = parseDateOnly(req.query.date) || parseDateOnly(formatDateOnly(new Date()));
  const period = TARGET_PERIODS.includes(req.query.period) ? req.query.period : 'monthly';
  const range = periodRange(period, date);

  let employees = [];
  if (req.permScope === 'own') {
    employees = await User.find({ _id: req.user._id }).select('name email team').lean();
  } else {
    const userFilter = { isActive: true, role: { $ne: 'admin' } };
    if (req.permScope === 'team') userFilter.team = { $in: req.teamIds || [] };
    if (req.query.employee) userFilter._id = String(req.query.employee);
    if (req.query.team) userFilter.team = String(req.query.team);
    employees = await User.find(userFilter).select('name email team').lean();
  }

  const targets = await WorkTarget.find({
    isActive: true,
    period,
    effectiveFrom: { $lte: date },
    $or: [{ effectiveTo: null }, { effectiveTo: { $gte: date } }],
  }).lean();
  const docs = await fetchWork({ req, from: range.from, to: range.to });

  const rows = employees.map((employee) => {
    const teamId = employee.team;
    const target = findTargetFor(targets, employee._id, teamId, date);
    const approved = docs.filter((doc) => {
      const empId = doc.employee && doc.employee._id ? doc.employee._id : doc.employee;
      return String(empId) === String(employee._id) && doc.status === 'approved';
    });
    const companyActual = approved.reduce((sum, doc) => sum + (doc.companyApplications || 0), 0);
    const easyActual = approved.reduce((sum, doc) => sum + (doc.easyApplyApplications || 0), 0);
    const totalActual = companyActual + easyActual;
    const companyTarget = target ? target.companyTarget : 0;
    const easyApplyTarget = target ? target.easyApplyTarget : 0;
    const totalTarget = companyTarget + easyApplyTarget;
    return {
      employee,
      target,
      actual: { company: companyActual, easyApply: easyActual, total: totalActual },
      remaining: {
        company: Math.max(0, companyTarget - companyActual),
        easyApply: Math.max(0, easyApplyTarget - easyActual),
        total: Math.max(0, totalTarget - totalActual),
      },
      percent: {
        company: companyTarget ? Number(((companyActual / companyTarget) * 100).toFixed(1)) : 0,
        easyApply: easyApplyTarget ? Number(((easyActual / easyApplyTarget) * 100).toFixed(1)) : 0,
        total: totalTarget ? Number(((totalActual / totalTarget) * 100).toFixed(1)) : 0,
      },
    };
  });

  res.json({ date: formatDateOnly(date), period, range: { from: range.from, to: range.to }, rows });
}));

router.get('/:id', requirePermission('targets', 'view'), asyncHandler(async (req, res) => {
  const target = await WorkTarget.findById(req.params.id)
    .populate('employee', 'name email').populate('team', 'name code').lean();
  if (!target) throw notFound('Target not found');
  const employeeId = refId(target.employee);
  const teamId = refId(target.team);
  const allowed = req.permScope === 'all'
    || (req.permScope === 'own' && String(employeeId) === String(req.user._id))
    || (req.permScope === 'team' && (req.teamIds || []).some((id) => String(id) === String(teamId)));
  if (!allowed) throw forbidden('This target is outside your scope');
  res.json({ item: target });
}));

router.post('/', requirePermission('targets', 'create'), asyncHandler(async (req, res) => {
  if (req.permScope === 'own') throw forbidden('You cannot create targets');
  const payload = parseTargetBody(req.body);
  payload.employee = req.body.employee || null;
  payload.team = req.body.team || null;
  await assertSubjectInScope(req, payload);
  await ensureNoOverlap(payload);
  payload.createdBy = req.user._id;

  const target = await WorkTarget.create(payload);
  await audit(req, {
    action: 'create', module: 'targets', entityId: target._id,
    description: `Created ${target.period} ${target.scope} target (${target.totalTarget} total)`,
  });
  res.status(201).json({ item: target });
}));

router.put('/:id', requirePermission('targets', 'edit'), asyncHandler(async (req, res) => {
  const target = await WorkTarget.findById(req.params.id);
  if (!target) throw notFound('Target not found');
  if (req.permScope === 'own') throw forbidden('You cannot edit targets');
  if (req.permScope === 'team' && !(req.teamIds || []).some((id) => String(id) === String(target.team))) {
    throw forbidden('This target is outside your team scope');
  }

  const payload = parseTargetBody({
    scope: req.body.scope || target.scope,
    period: req.body.period || target.period,
    companyTarget: req.body.companyTarget !== undefined ? req.body.companyTarget : target.companyTarget,
    easyApplyTarget: req.body.easyApplyTarget !== undefined ? req.body.easyApplyTarget : target.easyApplyTarget,
    effectiveFrom: req.body.effectiveFrom || target.effectiveFrom,
    effectiveTo: req.body.effectiveTo !== undefined ? req.body.effectiveTo : target.effectiveTo,
    isActive: req.body.isActive !== undefined ? req.body.isActive : target.isActive,
    notes: req.body.notes !== undefined ? req.body.notes : target.notes,
  });
  payload.employee = req.body.employee !== undefined ? req.body.employee : target.employee;
  payload.team = req.body.team !== undefined ? req.body.team : target.team;
  await assertSubjectInScope(req, payload);
  if (payload.isActive) await ensureNoOverlap(payload, target._id);

  Object.assign(target, payload);
  await target.save();
  await audit(req, { action: 'update', module: 'targets', entityId: target._id, description: `Updated ${target.period} target` });
  res.json({ item: target });
}));

router.delete('/:id', requirePermission('targets', 'delete'), asyncHandler(async (req, res) => {
  const target = await WorkTarget.findById(req.params.id);
  if (!target) throw notFound('Target not found');
  if (req.permScope === 'team' && !(req.teamIds || []).some((id) => String(id) === String(target.team))) {
    throw forbidden('This target is outside your team scope');
  }
  await target.deleteOne();
  await audit(req, { action: 'delete', module: 'targets', entityId: target._id, description: 'Deleted target' });
  res.json({ ok: true });
}));

module.exports = router;
