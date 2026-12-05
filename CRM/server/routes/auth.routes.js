const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const asyncHandler = require('../utils/asyncHandler');
const { User } = require('../models/User');
const { Team } = require('../models/Team');
const { signToken, authenticate } = require('../middleware/auth');
const { effectivePermissions, flattenPermissions } = require('../services/permissionService');
const { audit } = require('../services/auditService');
const { badRequest, unauthorized, notFound } = require('../utils/errors');
const { serializeUser } = require('../services/notifyService');
const { ROLE_LABELS, MODULES } = require('../config/constants');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please try again later.' },
});

const authPayload = async (user, token) => {
  const permissions = await effectivePermissions(user);
  const team = user.team ? await Team.findById(user.team).select('name code').lean() : null;
  return {
    token,
    user: { ...serializeUser(user), teamDetails: team },
    permissions,
    permissionList: flattenPermissions(permissions),
    meta: { modules: MODULES, roleLabels: ROLE_LABELS },
  };
};

router.post('/login', loginLimiter, asyncHandler(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!email || !password) throw badRequest('Email and password are required');

  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user || !user.isActive) throw unauthorized('Invalid email or password');

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) throw unauthorized('Invalid email or password');

  user.lastLoginAt = new Date();
  await user.save();

  const token = signToken(user);
  await audit({ user, ip: req.ip, method: req.method, originalUrl: req.originalUrl, headers: req.headers }, {
    action: 'login',
    module: 'auth',
    entityId: user._id,
    description: `${user.name} signed in`,
  });

  res.json(await authPayload(user, token));
}));

router.get('/me', authenticate, asyncHandler(async (req, res) => {
  res.json(await authPayload(req.user, null));
}));

router.post('/logout', authenticate, asyncHandler(async (req, res) => {
  await audit(req, { action: 'logout', module: 'auth', entityId: req.user._id, description: 'Signed out' });
  res.json({ ok: true });
}));

router.put('/password', authenticate, asyncHandler(async (req, res) => {
  const currentPassword = String(req.body.currentPassword || '');
  const newPassword = String(req.body.newPassword || '');
  if (newPassword.length < 8) throw badRequest('New password must be at least 8 characters');

  const user = await User.findById(req.user._id).select('+passwordHash');
  if (!user) throw notFound('User not found');
  const valid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!valid) throw badRequest('Current password is incorrect');

  user.passwordHash = await bcrypt.hash(newPassword, 12);
  await user.save();
  await audit(req, { action: 'change_password', module: 'profile', entityId: user._id, description: 'Changed own password' });
  res.json({ ok: true });
}));

module.exports = router;
