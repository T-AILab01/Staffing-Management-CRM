const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { Attendance } = require('../models/Attendance');
const { User } = require('../models/User');
const { requirePermission } = require('../middleware/permissions');
const { assertRecordScope, scopeFilter } = require('../middleware/scope');
const { parsePagination, paginationMeta, sanitizeSort } = require('../utils/helpers');
const { parseDateOnly, formatDateOnly } = require('../utils/dates');
const { badRequest, notFound, conflict, forbidden } = require('../utils/errors');
const { audit } = require('../services/auditService');

const router = express.Router();
const scopeOptions = { ownerFields: ['employee'], teamField: 'team' };

const resolveTargetEmployee = async (req, requestedId) => {
  let employeeId = requestedId || req.user._id;
  if (req.permScope === 'own') employeeId = req.user._id;
  if (req.permScope === 'team') employeeId = requestedId || req.user._id;

  const employee = await User.findById(employeeId).select('name team role isActive').lean();
  if (!employee) throw badRequest('Employee not found');
  if (!employee.isActive) throw badRequest('Employee account is inactive');
  if (req.permScope === 'team' && !(req.teamIds || []).some((id) => String(id) === String(employee.team))) {
    throw forbidden('You can only manage attendance for your team');
  }
  if (req.permScope === 'own' && String(employee._id) !== String(req.user._id)) {
    throw forbidden('You can only manage your own attendance');
  }
  return employee;
};

router.get('/', requirePermission('attendance', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  const scope = scopeFilter(req, req.permScope, scopeOptions);
  if (scope.$or) filter.$or = scope.$or;
  else Object.assign(filter, scope);
  if (req.query.employee) filter.employee = String(req.query.employee);
  if (req.query.status) filter.status = String(req.query.status);
  if (req.query.team) filter.team = String(req.query.team);
  if (req.query.from || req.query.to) {
    filter.workDate = {};
    if (req.query.from) filter.workDate.$gte = parseDateOnly(req.query.from);
    if (req.query.to) filter.workDate.$lte = parseDateOnly(req.query.to);
  }
  const sort = sanitizeSort(req.query.sort, ['workDate', 'status', 'createdAt'], '-workDate');
  const [items, total] = await Promise.all([
    Attendance.find(filter).populate('employee', 'name email role employeeCode').sort(sort).skip(skip).limit(limit).lean(),
    Attendance.countDocuments(filter),
  ]);
  res.json({ items, pagination: paginationMeta({ page, limit, total }) });
}));

router.get('/me/today', requirePermission('attendance', 'view'), asyncHandler(async (req, res) => {
  const today = parseDateOnly(formatDateOnly(new Date()));
  const item = await Attendance.findOne({ employee: req.user._id, workDate: today }).lean();
  res.json({ item, date: formatDateOnly(today) });
}));

router.get('/:id', requirePermission('attendance', 'view'), asyncHandler(async (req, res) => {
  const item = await Attendance.findById(req.params.id).populate('employee', 'name email').lean();
  if (!item) throw notFound('Attendance record not found');
  assertRecordScope(req, item, req.permScope, scopeOptions);
  res.json({ item });
}));

router.post('/', requirePermission('attendance', 'create'), asyncHandler(async (req, res) => {
  const workDate = parseDateOnly(req.body.workDate || formatDateOnly(new Date()));
  if (!workDate) throw badRequest('workDate must be in YYYY-MM-DD format');
  const employee = await resolveTargetEmployee(req, req.body.employee);

  const exists = await Attendance.findOne({ employee: employee._id, workDate }).lean();
  if (exists) throw conflict('Attendance for this employee and date already exists');

  const checkIn = req.body.checkIn ? new Date(req.body.checkIn) : null;
  const checkOut = req.body.checkOut ? new Date(req.body.checkOut) : null;
  if (checkIn && checkOut && checkOut <= checkIn) throw badRequest('Check-out must be after check-in');

  const attendance = await Attendance.create({
    employee: employee._id,
    workDate,
    checkIn,
    checkOut,
    status: req.body.status || 'present',
    notes: req.body.notes,
    team: employee.team || req.user.team || null,
    createdBy: req.user._id,
  });
  await audit(req, { action: 'create', module: 'attendance', entityId: attendance._id, description: `Marked attendance for ${employee.name}` });
  res.status(201).json({ item: attendance });
}));

router.put('/:id', requirePermission('attendance', 'edit'), asyncHandler(async (req, res) => {
  const attendance = await Attendance.findById(req.params.id);
  if (!attendance) throw notFound('Attendance record not found');
  assertRecordScope(req, attendance, req.permScope, scopeOptions);

  if (req.body.status) attendance.status = req.body.status;
  if (req.body.notes !== undefined) attendance.notes = req.body.notes;
  if (req.body.checkIn !== undefined) attendance.checkIn = req.body.checkIn ? new Date(req.body.checkIn) : null;
  if (req.body.checkOut !== undefined) attendance.checkOut = req.body.checkOut ? new Date(req.body.checkOut) : null;
  if (attendance.checkIn && attendance.checkOut && attendance.checkOut <= attendance.checkIn) {
    throw badRequest('Check-out must be after check-in');
  }
  await attendance.save();
  await audit(req, { action: 'update', module: 'attendance', entityId: attendance._id, description: 'Updated attendance record' });
  res.json({ item: attendance });
}));

router.post('/check-in', requirePermission('attendance', 'create'), asyncHandler(async (req, res) => {
  if (req.permScope !== 'own' && req.permScope !== 'all') {
    throw forbidden('Check-in is only available for your own attendance');
  }
  const today = parseDateOnly(formatDateOnly(new Date()));
  let attendance = await Attendance.findOne({ employee: req.user._id, workDate: today });
  if (attendance && attendance.checkIn) throw conflict('You have already checked in today');
  if (!attendance) {
    attendance = new Attendance({
      employee: req.user._id,
      workDate: today,
      status: 'present',
      team: req.user.team || null,
      createdBy: req.user._id,
    });
  }
  attendance.checkIn = new Date();
  if (req.body.notes) attendance.notes = req.body.notes;
  await attendance.save();
  await audit(req, { action: 'create', module: 'attendance', entityId: attendance._id, description: 'Checked in' });
  res.status(201).json({ item: attendance });
}));

router.post('/check-out', requirePermission('attendance', 'edit'), asyncHandler(async (req, res) => {
  if (req.permScope !== 'own' && req.permScope !== 'all') {
    throw forbidden('Check-out is only available for your own attendance');
  }
  const today = parseDateOnly(formatDateOnly(new Date()));
  const attendance = await Attendance.findOne({ employee: req.user._id, workDate: today });
  if (!attendance) throw notFound('No check-in found for today');
  if (attendance.checkOut) throw conflict('You have already checked out today');
  attendance.checkOut = new Date();
  await attendance.save();
  await audit(req, { action: 'update', module: 'attendance', entityId: attendance._id, description: 'Checked out' });
  res.json({ item: attendance });
}));

router.delete('/:id', requirePermission('attendance', 'delete'), asyncHandler(async (req, res) => {
  const attendance = await Attendance.findById(req.params.id);
  if (!attendance) throw notFound('Attendance record not found');
  assertRecordScope(req, attendance, req.permScope, scopeOptions);
  await attendance.deleteOne();
  await audit(req, { action: 'delete', module: 'attendance', entityId: attendance._id, description: 'Deleted attendance record' });
  res.json({ ok: true });
}));

module.exports = router;
