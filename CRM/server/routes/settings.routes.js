const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { Setting } = require('../models/Setting');
const { requirePermission } = require('../middleware/permissions');
const { audit } = require('../services/auditService');

const router = express.Router();

const DEFAULT_ORG = {
  companyName: 'Staffing Management CRM',
  defaultCurrency: 'USD',
  workWeek: 'mon-fri',
  timezone: 'UTC',
  notificationsEnabled: true,
  reviewSlaHours: 48,
  evidenceDisclaimer: 'Evidence is supporting information only and is not automatic proof of a successful application submission.',
};

router.get('/', requirePermission('settings', 'view'), asyncHandler(async (req, res) => {
  const doc = await Setting.findOne({ key: 'org' }).lean();
  res.json({ settings: { ...DEFAULT_ORG, ...((doc && doc.value) || {}) } });
}));

router.put('/', requirePermission('settings', 'configure'), asyncHandler(async (req, res) => {
  const current = await Setting.findOne({ key: 'org' }).lean();
  const next = { ...DEFAULT_ORG, ...((current && current.value) || {}) };
  if (req.body.companyName !== undefined) next.companyName = String(req.body.companyName).trim().slice(0, 120);
  if (req.body.defaultCurrency !== undefined) next.defaultCurrency = String(req.body.defaultCurrency).toUpperCase().slice(0, 8);
  if (req.body.workWeek !== undefined) next.workWeek = ['mon-fri', 'mon-sat', 'all'].includes(req.body.workWeek) ? req.body.workWeek : next.workWeek;
  if (req.body.timezone !== undefined) next.timezone = String(req.body.timezone).slice(0, 60);
  if (req.body.notificationsEnabled !== undefined) next.notificationsEnabled = Boolean(req.body.notificationsEnabled);
  if (req.body.reviewSlaHours !== undefined) next.reviewSlaHours = Math.max(1, Math.min(720, Number(req.body.reviewSlaHours) || 48));
  if (req.body.evidenceDisclaimer !== undefined) next.evidenceDisclaimer = String(req.body.evidenceDisclaimer).slice(0, 500);

  await Setting.findOneAndUpdate(
    { key: 'org' },
    { $set: { value: next }, updatedBy: req.user._id },
    { upsert: true, new: true },
  );
  await audit(req, { action: 'configure', module: 'settings', entityId: 'org', description: 'Updated organisation settings' });
  res.json({ settings: next });
}));

module.exports = router;
