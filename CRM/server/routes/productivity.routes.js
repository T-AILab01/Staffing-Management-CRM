const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { requirePermission } = require('../middleware/permissions');
const { parseDateOnly, formatDateOnly, addDays } = require('../utils/dates');
const { badRequest } = require('../utils/errors');
const { buildProductivityOverview } = require('../services/productivityService');
const { TARGET_PERIODS } = require('../config/constants');

const router = express.Router();

const resolveRange = (query, defaultDays = 30) => {
  const today = parseDateOnly(formatDateOnly(new Date()));
  const to = parseDateOnly(query.to) || today;
  const from = parseDateOnly(query.from) || addDays(to, -(defaultDays - 1));
  if (!from || !to) throw badRequest('Invalid date range');
  if (from > to) throw badRequest('Start date must be before end date');
  const days = Math.round((to - from) / 86400000) + 1;
  if (days > 400) throw badRequest('Date range cannot exceed 400 days');
  return { from, to, days };
};

router.get('/overview', requirePermission('productivity', 'view'), asyncHandler(async (req, res) => {
  const { from, to } = resolveRange(req.query);
  const groupBy = ['daily', 'weekly', 'monthly'].includes(req.query.groupBy) ? req.query.groupBy : 'daily';
  const period = TARGET_PERIODS.includes(req.query.period) ? req.query.period : 'monthly';
  const anchorDate = parseDateOnly(req.query.date) || parseDateOnly(formatDateOnly(to));
  if (req.query.employeeId) {
    // The service enforces scope for employee-level drilldowns.
  }
  const overview = await buildProductivityOverview({
    req,
    from,
    to,
    groupBy,
    employeeId: req.query.employeeId,
    teamId: req.query.teamId,
    date: anchorDate,
    period,
  });
  res.json(overview);
}));

router.get('/me', requirePermission('productivity', 'view'), asyncHandler(async (req, res) => {
  const { from, to } = resolveRange(req.query);
  const groupBy = ['daily', 'weekly', 'monthly'].includes(req.query.groupBy) ? req.query.groupBy : 'daily';
  const period = TARGET_PERIODS.includes(req.query.period) ? req.query.period : 'monthly';
  const overview = await buildProductivityOverview({
    req,
    from,
    to,
    groupBy,
    employeeId: String(req.user._id),
    date: parseDateOnly(req.query.date) || parseDateOnly(formatDateOnly(to)),
    period,
  });
  res.json(overview);
}));

module.exports = router;
module.exports.resolveRange = resolveRange;
