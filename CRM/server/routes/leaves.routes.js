const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { Leave } = require('../models/Leave');
const { Attendance } = require('../models/Attendance');
const { User } = require('../models/User');
const { Team } = require('../models/Team');
const { requirePermission } = require('../middleware/permissions');
const { assertRecordScope, scopeFilter } = require('../middleware/scope');
const { parsePagination, paginationMeta, sanitizeSort } = require('../utils/helpers');
const { parseDateOnly, formatDateOnly, enumerateDays, DAY_MS } = require('../utils/dates');
const { badRequest, notFound, conflict, forbidden } = require('../utils/errors');
const { audit } = require('../services/auditService');
const { createNotification, notifyMany } = require('../services/notifyService');

const router = express.Router();
const scopeOptions = { ownerFields: ['employee'], teamField: 'team' };
const LEAVE_TYPES = ['casual', 'sick', 'earned', 'unpaid', 'maternity', 'other'];

const computeDays = (from, to, halfDay) => {
  const days = Math.round((to.getTime() - from.getTime()) / DAY_MS) + 1;
  if (days < 1) throw badRequest('Leave end date must be on or after the start date');
  if (halfDay && days === 1) return 0.5;
  return days;
};

const ensureNoOverlap = async (employee, from, to, excludeId) => {
  const filter = {
    employee,
    status: { $in: ['pending', 'approved'] },
    fromDate: { $lte: to },
    toDate: { $gte: from },
  };
  if (excludeId) filter._id = { $ne: excludeId };
  const clash = await Leave.findOne(filter).lean();
  if (clash) throw conflict('This leave overlaps with an existing pending or approved leave');
};

const notifyApprovers = async (leave) => {
  const recipients = [];
  if (leave.team) {
    const team = await Team.findById(leave.team).select('leader').lean();
    if (team && team.leader) recipients.push(team.leader);
  }
  const hrUsers = await User.find({ role: 'hr', isActive: true }).select('_id').lean();
  hrUsers.forEach((hr) => recipients.push(hr._id));
  await notifyMany(recipients, {
    title: 'Leave request pending',
    message: `${leave.days} day(s) ${leave.type} leave requested`,
    type: 'warning',
    link: '#/leaves',
  });
};

router.get('/', requirePermission('leaves', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  const scope = scopeFilter(req, req.permScope, scopeOptions);
  if (scope.$or) filter.$or = scope.$or;
  else Object.assign(filter, scope);
  if (req.query.status) filter.status = String(req.query.status);
  if (req.query.type) filter.type = String(req.query.type);
  if (req.query.employee) filter.employee = String(req.query.employee);
  if (req.query.from || req.query.to) {
    filter.fromDate = {};
    if (req.query.from) filter.fromDate.$gte = parseDateOnly(req.query.from);
    if (req.query.to) filter.fromDate.$lte = parseDateOnly(req.query.to);
  }
  const sort = sanitizeSort(req.query.sort, ['fromDate', 'status', 'createdAt'], '-createdAt');
  const [items, total] = await Promise.all([
    Leave.find(filter)
      .populate('employee', 'name email role employeeCode')
      .populate('decidedBy', 'name')
      .sort(sort).skip(skip).limit(limit).lean(),
    Leave.countDocuments(filter),
  ]);
  res.json({ items, pagination: paginationMeta({ page, limit, total }) });
}));

router.post('/', requirePermission('leaves', 'create'), asyncHandler(async (req, res) => {
  const from = parseDateOnly(req.body.fromDate);
  const to = parseDateOnly(req.body.toDate || req.body.fromDate);
  if (!from || !to) throw badRequest('fromDate and toDate must be valid dates (YYYY-MM-DD)');
  if (!req.body.reason) throw badRequest('Leave reason is required');

  let employeeId = req.user._id;
  let employee = req.user;
  if (req.permScope === 'all' && req.body.employee) {
    employee = await User.findById(req.body.employee).select('name team role isActive').lean();
    if (!employee) throw badRequest('Employee not found');
    employeeId = employee._id;
  } else if (req.permScope === 'team' && req.body.employee) {
    employee = await User.findById(req.body.employee).select('name team role isActive').lean();
    if (!employee) throw badRequest('Employee not found');
    if (!(req.teamIds || []).some((id) => String(id) === String(employee.team))) {
      throw forbidden('You can only request leave for your team members');
    }
    employeeId = employee._id;
  }

  await ensureNoOverlap(employeeId, from, to);
  const days = computeDays(from, to, req.body.halfDay);

  const leave = await Leave.create({
    employee: employeeId,
    type: LEAVE_TYPES.includes(req.body.type) ? req.body.type : 'casual',
    fromDate: from,
    toDate: to,
    days,
    reason: req.body.reason,
    status: 'pending',
    team: employee.team || req.user.team || null,
    createdBy: req.user._id,
  });

  await notifyApprovers(leave);
  await audit(req, { action: 'create', module: 'leaves', entityId: leave._id, description: `Applied for ${days} day(s) leave` });
  res.status(201).json({ item: leave });
}));

router.put('/:id', requirePermission('leaves', 'edit'), asyncHandler(async (req, res) => {
  const leave = await Leave.findById(req.params.id);
  if (!leave) throw notFound('Leave request not found');
  assertRecordScope(req, leave, req.permScope, scopeOptions);
  if (leave.status !== 'pending') throw badRequest('Only pending leaves can be edited');

  if (req.body.fromDate || req.body.toDate) {
    const from = parseDateOnly(req.body.fromDate || formatDateOnly(leave.fromDate));
    const to = parseDateOnly(req.body.toDate || formatDateOnly(leave.toDate));
    if (!from || !to) throw badRequest('Invalid leave dates');
    await ensureNoOverlap(leave.employee, from, to, leave._id);
    leave.fromDate = from;
    leave.toDate = to;
    leave.days = computeDays(from, to, req.body.halfDay);
  }
  if (req.body.type && LEAVE_TYPES.includes(req.body.type)) leave.type = req.body.type;
  if (req.body.reason) leave.reason = req.body.reason;
  await leave.save();
  await audit(req, { action: 'update', module: 'leaves', entityId: leave._id, description: 'Updated leave request' });
  res.json({ item: leave });
}));

router.post('/:id/approve', requirePermission('leaves', 'approve'), asyncHandler(async (req, res) => {
  const leave = await Leave.findById(req.params.id).populate('employee', 'name');
  if (!leave) throw notFound('Leave request not found');
  assertRecordScope(req, leave, req.permScope, scopeOptions);
  if (leave.status !== 'pending') throw badRequest('Only pending leave requests can be approved');

  leave.status = 'approved';
  leave.decidedBy = req.user._id;
  leave.decidedAt = new Date();
  leave.decisionNote = req.body.note;
  await leave.save();

  const days = enumerateDays(leave.fromDate, leave.toDate).filter((d) => d.getUTCDay() !== 0 && d.getUTCDay() !== 6);
  if (days.length) {
    await Attendance.bulkWrite(days.map((date) => ({
      updateOne: {
        filter: { employee: leave.employee._id, workDate: date },
        update: {
          $setOnInsert: {
            status: 'leave', team: leave.team, notes: `Approved ${leave.type} leave`, createdBy: req.user._id,
          },
        },
        upsert: true,
      },
    })));
  }

  await createNotification({
    user: leave.employee._id,
    title: 'Leave approved',
    message: `${leave.days} day(s) leave approved`,
    type: 'success',
    link: '#/leaves',
  });
  await audit(req, { action: 'approve', module: 'leaves', entityId: leave._id, description: `Approved leave for ${leave.employee.name}` });
  res.json({ item: leave });
}));

router.post('/:id/reject', requirePermission('leaves', 'reject'), asyncHandler(async (req, res) => {
  const leave = await Leave.findById(req.params.id).populate('employee', 'name');
  if (!leave) throw notFound('Leave request not found');
  assertRecordScope(req, leave, req.permScope, scopeOptions);
  if (leave.status !== 'pending') throw badRequest('Only pending leave requests can be rejected');
  if (!req.body.reason) throw badRequest('A rejection reason is required');

  leave.status = 'rejected';
  leave.decidedBy = req.user._id;
  leave.decidedAt = new Date();
  leave.decisionNote = req.body.reason;
  await leave.save();

  await createNotification({
    user: leave.employee._id,
    title: 'Leave rejected',
    message: req.body.reason,
    type: 'error',
    link: '#/leaves',
  });
  await audit(req, { action: 'reject', module: 'leaves', entityId: leave._id, description: `Rejected leave for ${leave.employee.name}` });
  res.json({ item: leave });
}));

router.post('/:id/cancel', asyncHandler(async (req, res) => {
  const leave = await Leave.findById(req.params.id);
  if (!leave) throw notFound('Leave request not found');
  if (String(leave.employee) !== String(req.user._id)) {
    throw forbidden('Only the requesting employee can cancel this leave');
  }
  if (!['pending', 'approved'].includes(leave.status)) throw badRequest('This leave cannot be cancelled');
  leave.status = 'cancelled';
  await leave.save();

  if (leave.fromDate) {
    const days = enumerateDays(leave.fromDate, leave.toDate);
    await Attendance.deleteMany({
      employee: leave.employee,
      workDate: { $in: days },
      status: 'leave',
    });
  }
  await audit(req, { action: 'update', module: 'leaves', entityId: leave._id, description: 'Cancelled leave request' });
  res.json({ item: leave });
}));

router.delete('/:id', requirePermission('leaves', 'delete'), asyncHandler(async (req, res) => {
  const leave = await Leave.findById(req.params.id);
  if (!leave) throw notFound('Leave request not found');
  assertRecordScope(req, leave, req.permScope, scopeOptions);
  await leave.deleteOne();
  await audit(req, { action: 'delete', module: 'leaves', entityId: leave._id, description: 'Deleted leave request' });
  res.json({ ok: true });
}));

module.exports = router;
