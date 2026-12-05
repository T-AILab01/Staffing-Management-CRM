const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { AuditLog } = require('../models/AuditLog');
const { requirePermission } = require('../middleware/permissions');
const { parsePagination, paginationMeta, escapeRegex } = require('../utils/helpers');
const { parseDateOnly } = require('../utils/dates');

const router = express.Router();

router.get('/', requirePermission('auditLogs', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  if (req.query.module) filter.module = String(req.query.module);
  if (req.query.action) filter.action = String(req.query.action);
  if (req.query.actor) filter.actor = String(req.query.actor);
  if (req.query.from || req.query.to) {
    filter.createdAt = {};
    if (req.query.from) filter.createdAt.$gte = parseDateOnly(req.query.from);
    if (req.query.to) filter.createdAt.$lte = new Date(parseDateOnly(req.query.to).getTime() + 86399999);
  }
  if (req.query.q) {
    const rx = new RegExp(escapeRegex(String(req.query.q).slice(0, 80)), 'i');
    filter.$or = [{ description: rx }, { actorName: rx }, { path: rx }];
  }

  const [items, total] = await Promise.all([
    AuditLog.find(filter).sort('-createdAt').skip(skip).limit(limit).lean(),
    AuditLog.countDocuments(filter),
  ]);
  res.json({ items, pagination: paginationMeta({ page, limit, total }) });
}));

module.exports = router;
