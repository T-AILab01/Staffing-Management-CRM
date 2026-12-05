const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { Notification } = require('../models/Notification');
const { requirePermission } = require('../middleware/permissions');
const { parsePagination, paginationMeta } = require('../utils/helpers');
const { notFound } = require('../utils/errors');

const router = express.Router();

router.get('/', requirePermission('notifications', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { user: req.user._id };
  if (req.query.unread === 'true') filter.readAt = null;
  const [items, total, unread] = await Promise.all([
    Notification.find(filter).sort('-createdAt').skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user: req.user._id, readAt: null }),
  ]);
  res.json({ items, unread, pagination: paginationMeta({ page, limit, total }) });
}));

router.get('/unread-count', requirePermission('notifications', 'view'), asyncHandler(async (req, res) => {
  const unread = await Notification.countDocuments({ user: req.user._id, readAt: null });
  res.json({ unread });
}));

router.put('/read-all', requirePermission('notifications', 'edit'), asyncHandler(async (req, res) => {
  await Notification.updateMany({ user: req.user._id, readAt: null }, { $set: { readAt: new Date() } });
  res.json({ ok: true });
}));

router.put('/:id/read', requirePermission('notifications', 'edit'), asyncHandler(async (req, res) => {
  const notification = await Notification.findOne({ _id: req.params.id, user: req.user._id });
  if (!notification) throw notFound('Notification not found');
  if (!notification.readAt) {
    notification.readAt = new Date();
    await notification.save();
  }
  res.json({ item: notification });
}));

router.delete('/:id', requirePermission('notifications', 'edit'), asyncHandler(async (req, res) => {
  const notification = await Notification.findOne({ _id: req.params.id, user: req.user._id });
  if (!notification) throw notFound('Notification not found');
  await notification.deleteOne();
  res.json({ ok: true });
}));

module.exports = router;
