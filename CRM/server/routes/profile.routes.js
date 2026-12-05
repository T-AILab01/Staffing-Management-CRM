const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { User } = require('../models/User');
const { Team } = require('../models/Team');
const { requirePermission } = require('../middleware/permissions');
const { serializeUser } = require('../services/notifyService');
const { effectivePermissions, flattenPermissions } = require('../services/permissionService');
const { audit } = require('../services/auditService');
const { badRequest, notFound } = require('../utils/errors');

const router = express.Router();

router.get('/', asyncHandler(async (req, res) => {
  const team = req.user.team ? await Team.findById(req.user.team).select('name code department leader').lean() : null;
  const permissions = await effectivePermissions(req.user);
  res.json({
    user: { ...serializeUser(req.user), teamDetails: team },
    permissions,
    permissionList: flattenPermissions(permissions),
  });
}));

router.put('/', asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) throw notFound('User not found');

  const updates = {};
  ['name', 'phone'].forEach((field) => {
    if (req.body[field] !== undefined) updates[field] = String(req.body[field] || '').trim();
  });
  if (!updates.name && req.body.name !== undefined) throw badRequest('Name cannot be empty');
  if (req.body.designation !== undefined) updates.designation = String(req.body.designation || '').trim();
  if (req.body.settings) {
    updates.settings = {
      ...(user.settings ? user.settings.toObject() : {}),
      theme: ['light', 'dark'].includes(req.body.settings.theme) ? req.body.settings.theme : user.settings.theme,
      emailNotifications: req.body.settings.emailNotifications !== undefined
        ? Boolean(req.body.settings.emailNotifications)
        : user.settings.emailNotifications,
      dashboardDensity: ['comfortable', 'compact'].includes(req.body.settings.dashboardDensity)
        ? req.body.settings.dashboardDensity
        : user.settings.dashboardDensity,
    };
  }

  Object.assign(user, updates);
  await user.save();
  await audit(req, { action: 'update', module: 'profile', entityId: user._id, description: 'Updated own profile' });
  res.json({ user: serializeUser(user) });
}));

router.put('/preferences', asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) throw notFound('User not found');
  if (req.body.theme && !['light', 'dark'].includes(req.body.theme)) {
    throw badRequest('Theme must be light or dark');
  }
  user.settings = {
    ...(user.settings ? user.settings.toObject() : {}),
    ...(req.body.theme ? { theme: req.body.theme } : {}),
    ...(req.body.emailNotifications !== undefined ? { emailNotifications: Boolean(req.body.emailNotifications) } : {}),
    ...(req.body.dashboardDensity ? { dashboardDensity: req.body.dashboardDensity } : {}),
  };
  await user.save();
  res.json({ settings: user.settings });
}));

router.get('/directory', requirePermission('employees', 'view'), asyncHandler(async (req, res) => {
  const filter = { isActive: true };
  if (req.permScope === 'team') filter.team = { $in: req.teamIds || [] };
  if (req.permScope === 'own') filter._id = req.user._id;
  const items = await User.find(filter).select('name email role designation team').populate('team', 'name').sort('name').lean();
  res.json({ items });
}));

module.exports = router;
