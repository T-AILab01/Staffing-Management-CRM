const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { RolePermission, UserPermission, PermissionAudit } = require('../models/Permission');
const { User } = require('../models/User');
const { ROLES, MODULES, ACTIONS, SCOPES, ROLE_DEFAULTS, ROLE_LABELS } = require('../config/constants');
const { requirePermission } = require('../middleware/permissions');
const {
  getRoleGrants, getUserOverrides, effectivePermissions, sanitizeGrants, sanitizeOverrides,
  diffGrants, clearCache, fullAccess,
} = require('../services/permissionService');
const { badRequest, notFound, forbidden } = require('../utils/errors');
const { parsePagination, paginationMeta } = require('../utils/helpers');
const { audit } = require('../services/auditService');

const router = express.Router();

const recordAudit = async (req, payload) => {
  try {
    await PermissionAudit.create({ actor: req.user._id, actorName: req.user.name, ...payload });
  } catch (err) {
    console.error('Permission audit failed:', err.message);
  }
};

router.get('/me', asyncHandler(async (req, res) => {
  const permissions = await effectivePermissions(req.user);
  res.json({ permissions });
}));

router.get('/matrix', requirePermission('permissions', 'view'), asyncHandler(async (req, res) => {
  const roles = Object.values(ROLES);
  const docs = await RolePermission.find({ role: { $in: roles.filter((r) => r !== ROLES.ADMIN) } }).lean();
  const byRole = {};
  roles.forEach((role) => {
    if (role === ROLES.ADMIN) {
      byRole[role] = fullAccess();
      return;
    }
    const doc = docs.find((d) => d.role === role);
    byRole[role] = sanitizeGrants({
      ...(ROLE_DEFAULTS[role] || {}),
      ...((doc && doc.grants) || {}),
    });
  });
  res.json({
    modules: MODULES,
    actions: ACTIONS,
    scopes: SCOPES,
    roleLabels: ROLE_LABELS,
    roles: byRole,
    lockedRoles: [ROLES.ADMIN],
  });
}));

router.put('/roles/:role', requirePermission('permissions', 'configure'), asyncHandler(async (req, res) => {
  const { role } = req.params;
  if (!Object.values(ROLES).includes(role)) throw badRequest('Unknown role');
  if (role === ROLES.ADMIN) {
    throw forbidden('Admin permissions are fixed and can never be reduced');
  }

  const before = await getRoleGrants(role);
  const next = sanitizeGrants(req.body.grants);
  const changes = diffGrants(before, next);
  if (!changes.length) {
    res.json({ ok: true, changes: [] });
    return;
  }

  await RolePermission.findOneAndUpdate(
    { role },
    { $set: { grants: next }, $inc: { version: 1 }, updatedBy: req.user._id },
    { upsert: true, new: true },
  );
  clearCache();

  await recordAudit(req, {
    targetType: 'role',
    targetId: role,
    targetLabel: ROLE_LABELS[role],
    changes,
    note: req.body.note,
  });
  await audit(req, {
    action: 'configure', module: 'permissions', entityId: role,
    description: `Updated role permissions for ${ROLE_LABELS[role]} (${changes.length} changes)`,
  });

  res.json({ ok: true, changes, grants: await getRoleGrants(role) });
}));

router.get('/users/:id', requirePermission('permissions', 'view'), asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select('name email role team isActive').lean();
  if (!user) throw notFound('User not found');
  const [overrides, effective, roleGrants] = await Promise.all([
    getUserOverrides(user._id),
    effectivePermissions(user),
    getRoleGrants(user.role),
  ]);
  res.json({
    user,
    roleGrants,
    overrides: overrides || {},
    hasOverrides: Boolean(overrides),
    effective,
    locked: user.role === ROLES.ADMIN,
  });
}));

router.put('/users/:id', requirePermission('permissions', 'configure'), asyncHandler(async (req, res) => {
  const target = await User.findById(req.params.id).select('name email role isActive');
  if (!target) throw notFound('User not found');
  if (target.role === ROLES.ADMIN) {
    throw forbidden('Admin always keeps full access; Admin overrides are not allowed');
  }

  const before = await effectivePermissions(target);
  const overrides = sanitizeOverrides(req.body.grants);
  clearCache();
  await UserPermission.findOneAndUpdate(
    { user: target._id },
    { $set: { grants: overrides }, $inc: { version: 1 }, updatedBy: req.user._id },
    { upsert: true, new: true },
  );
  target.permissionsUpdatedAt = new Date();
  await target.save();
  const after = await effectivePermissions(target);
  const changes = diffGrants(before, after);

  await recordAudit(req, {
    targetType: 'user',
    targetId: String(target._id),
    targetLabel: `${target.name} (${target.email})`,
    changes,
    note: req.body.note,
  });
  await audit(req, {
    action: 'configure', module: 'permissions', entityId: target._id,
    description: `Updated individual permission overrides for ${target.name} (${changes.length} changes)`,
  });

  res.json({ ok: true, changes, overrides, effective: after });
}));

router.delete('/users/:id', requirePermission('permissions', 'configure'), asyncHandler(async (req, res) => {
  const target = await User.findById(req.params.id).select('name email role');
  if (!target) throw notFound('User not found');
  if (target.role === ROLES.ADMIN) throw forbidden('Admin permission overrides are locked');

  const before = await effectivePermissions(target);
  await UserPermission.deleteOne({ user: target._id });
  target.permissionsUpdatedAt = new Date();
  await target.save();
  clearCache();
  const after = await effectivePermissions(target);
  const changes = diffGrants(before, after);

  await recordAudit(req, {
    targetType: 'user',
    targetId: String(target._id),
    targetLabel: `${target.name} (${target.email})`,
    changes,
    note: req.body.note || 'Reset overrides to role defaults',
  });
  await audit(req, {
    action: 'configure', module: 'permissions', entityId: target._id,
    description: `Reset permission overrides for ${target.name}`,
  });

  res.json({ ok: true, changes, effective: after });
}));

router.get('/audit', requirePermission('permissions', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  if (req.query.targetType) filter.targetType = String(req.query.targetType);
  if (req.query.targetId) filter.targetId = String(req.query.targetId);
  const [items, total] = await Promise.all([
    PermissionAudit.find(filter).sort('-createdAt').skip(skip).limit(limit).lean(),
    PermissionAudit.countDocuments(filter),
  ]);
  res.json({ items, pagination: paginationMeta({ page, limit, total }) });
}));

module.exports = router;
