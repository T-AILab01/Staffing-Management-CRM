const express = require('express');
const bcrypt = require('bcryptjs');
const asyncHandler = require('../utils/asyncHandler');
const { User } = require('../models/User');
const { Team } = require('../models/Team');
const { ROLES, ROLE_LABELS } = require('../config/constants');
const { requirePermission } = require('../middleware/permissions');
const { scopeFilter, assertRecordScope } = require('../middleware/scope');
const { parsePagination, paginationMeta, sanitizeSort, escapeRegex } = require('../utils/helpers');
const { badRequest, notFound, forbidden, conflict } = require('../utils/errors');
const { audit } = require('../services/auditService');
const { notifyMany, adminIds } = require('../services/notifyService');
const { clearCache } = require('../services/permissionService');

const router = express.Router();
const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const findTeam = async (teamId) => {
  if (!teamId) return null;
  return Team.findById(teamId).select('name code leader').lean();
};

const assertCanManageRole = (actor, role) => {
  if (role === ROLES.ADMIN && actor.role !== ROLES.ADMIN) {
    throw forbidden('Only an Admin can manage Admin accounts');
  }
  if (actor.role === ROLES.HR && role !== ROLES.EMPLOYEE) {
    throw forbidden('HR can only create Employee accounts');
  }
  if (![ROLES.ADMIN, ROLES.HR].includes(actor.role)) {
    throw forbidden('Only Admin or HR can manage employees');
  }
};

const assertNotLastAdmin = async (target, updates) => {
  if (target.role !== ROLES.ADMIN) return;
  const removingAdmin = updates.role && updates.role !== ROLES.ADMIN;
  const deactivating = updates.isActive === false;
  if (!removingAdmin && !deactivating) return;
  const count = await User.countDocuments({ role: ROLES.ADMIN, isActive: true, _id: { $ne: target._id } });
  if (count === 0) throw badRequest('The system must keep at least one active Admin');
};

const teamScopeFilter = (req, filter) => {
  if (req.permScope === 'all') return filter;
  if (req.permScope === 'team') {
    filter.team = { $in: req.teamIds || [] };
    return filter;
  }
  filter._id = req.user._id;
  return filter;
};

router.get('/', requirePermission('employees', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = teamScopeFilter(req, {});
  if (req.query.q) {
    const rx = new RegExp(escapeRegex(String(req.query.q).slice(0, 80)), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { employeeCode: rx }, { designation: rx }];
  }
  if (req.query.role) filter.role = String(req.query.role);
  if (req.query.team) filter.team = String(req.query.team);
  if (req.query.status === 'active') filter.isActive = true;
  if (req.query.status === 'inactive') filter.isActive = false;

  const sort = sanitizeSort(req.query.sort, ['name', 'email', 'role', 'createdAt', 'joinedAt', 'employeeCode'], 'name');
  const [items, total] = await Promise.all([
    User.find(filter)
      .select('-passwordHash')
      .populate('team', 'name code')
      .sort(sort).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  res.json({ items, pagination: paginationMeta({ page, limit, total }) });
}));

router.get('/options', requirePermission('employees', 'view'), asyncHandler(async (req, res) => {
  const filter = { isActive: true };
  if (req.permScope === 'team') filter.team = { $in: req.teamIds || [] };
  if (req.permScope === 'own') filter._id = req.user._id;
  const items = await User.find(filter).select('name email role team').sort('name').lean();
  res.json({ items });
}));

router.get('/:id', requirePermission('employees', 'view'), asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select('-passwordHash').populate('team', 'name code leader').lean();
  if (!user) throw notFound('Employee not found');
  assertRecordScope(req, user, req.permScope, { ownerFields: ['_id'], teamField: 'team' });
  res.json({ item: user });
}));

router.post('/', requirePermission('employees', 'create'), asyncHandler(async (req, res) => {
  const { name, email, password, role = ROLES.EMPLOYEE, team, designation, phone, employeeCode, joinedAt } = req.body;
  if (!name || !email || !password) throw badRequest('Name, email and password are required');
  if (!EMAIL_RX.test(String(email))) throw badRequest('A valid email is required');
  if (String(password).length < 8) throw badRequest('Password must be at least 8 characters');
  if (!Object.values(ROLES).includes(role)) throw badRequest('Invalid role');

  assertCanManageRole(req.user, role);

  const normalizedEmail = String(email).toLowerCase().trim();
  const exists = await User.findOne({ email: normalizedEmail }).lean();
  if (exists) throw conflict('An account with this email already exists');

  if (team) {
    const teamDoc = await findTeam(team);
    if (!teamDoc) throw badRequest('Selected team does not exist');
  }

  const passwordHash = await bcrypt.hash(String(password), 12);
  const user = await User.create({
    name: String(name).trim(),
    email: normalizedEmail,
    passwordHash,
    role,
    team: team || null,
    designation,
    phone,
    employeeCode: employeeCode || undefined,
    joinedAt: joinedAt ? new Date(joinedAt) : new Date(),
    createdBy: req.user._id,
  });

  await audit(req, {
    action: 'create', module: 'employees', entityId: user._id,
    description: `Created ${ROLE_LABELS[role]} account for ${user.name}`,
  });
  await notifyMany([user._id], {
    title: 'Welcome to Staffing CRM',
    message: 'Your account has been created. Please update your profile and explore your dashboard.',
    type: 'success', link: '#/profile',
  });

  res.status(201).json({ item: user.toSafeJSON() });
}));

router.put('/:id', requirePermission('employees', 'edit'), asyncHandler(async (req, res) => {
  const target = await User.findById(req.params.id);
  if (!target) throw notFound('Employee not found');
  assertRecordScope(req, target, req.permScope, { ownerFields: ['_id'], teamField: 'team' });
  if (target.role === ROLES.ADMIN && req.user.role !== ROLES.ADMIN) {
    throw forbidden('Only an Admin can modify an Admin account');
  }

  const updates = {};
  const editable = ['name', 'email', 'designation', 'phone', 'employeeCode', 'joinedAt', 'team'];
  editable.forEach((field) => {
    if (req.body[field] !== undefined) updates[field] = req.body[field];
  });

  if (req.body.role !== undefined && req.body.role !== target.role) {
    if (req.user.role !== ROLES.ADMIN) throw forbidden('Only an Admin can change roles');
    if (!Object.values(ROLES).includes(req.body.role)) throw badRequest('Invalid role');
    updates.role = req.body.role;
  }
  if (req.body.isActive !== undefined) {
    if (req.user.role !== ROLES.ADMIN && target.role !== ROLES.EMPLOYEE) {
      throw forbidden('Only an Admin can activate or deactivate this account');
    }
    if (String(req.user._id) === String(target._id) && req.body.isActive === false) {
      throw badRequest('You cannot deactivate your own account');
    }
    updates.isActive = Boolean(req.body.isActive);
  }
  if (req.body.password !== undefined && req.body.password !== '') {
    if (req.user.role !== ROLES.ADMIN && String(req.user._id) !== String(target._id)) {
      throw forbidden('Only an Admin can reset another user password');
    }
    if (String(req.body.password).length < 8) throw badRequest('Password must be at least 8 characters');
    target.passwordHash = await bcrypt.hash(String(req.body.password), 12);
  }

  if (updates.email) {
    updates.email = String(updates.email).toLowerCase().trim();
    if (!EMAIL_RX.test(updates.email)) throw badRequest('A valid email is required');
    const clash = await User.findOne({ email: updates.email, _id: { $ne: target._id } }).lean();
    if (clash) throw conflict('Another account already uses this email');
  }
  if (updates.team !== undefined) {
    if (updates.team && !(await findTeam(updates.team))) throw badRequest('Selected team does not exist');
    if (req.permScope !== 'all' && String(updates.team) !== String(target.team)) {
      throw forbidden('You cannot move this account to another team');
    }
  }
  if (updates.employeeCode) {
    const clash = await User.findOne({ employeeCode: updates.employeeCode, _id: { $ne: target._id } }).lean();
    if (clash) throw conflict('Employee code is already in use');
  }

  await assertNotLastAdmin(target, updates);

  Object.assign(target, updates);
  if (updates.role || updates.isActive !== undefined) target.permissionsUpdatedAt = new Date();
  await target.save();
  clearCache();

  await audit(req, {
    action: 'update', module: 'employees', entityId: target._id,
    description: `Updated account for ${target.name}`,
  });
  res.json({ item: target.toSafeJSON() });
}));

router.delete('/:id', requirePermission('employees', 'delete'), asyncHandler(async (req, res) => {
  const target = await User.findById(req.params.id);
  if (!target) throw notFound('Employee not found');
  assertRecordScope(req, target, req.permScope, { ownerFields: ['_id'], teamField: 'team' });
  if (String(target._id) === String(req.user._id)) throw badRequest('You cannot deactivate your own account');
  if (target.role === ROLES.ADMIN && req.user.role !== ROLES.ADMIN) {
    throw forbidden('Only an Admin can deactivate an Admin account');
  }
  await assertNotLastAdmin(target, { isActive: false });

  target.isActive = false;
  target.permissionsUpdatedAt = new Date();
  await target.save();
  clearCache();

  await audit(req, {
    action: 'delete', module: 'employees', entityId: target._id,
    description: `Deactivated account for ${target.name}`,
  });
  res.json({ ok: true });
}));

module.exports = router;
