const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { DailyWork } = require('../models/DailyWork');
const { requirePermission } = require('../middleware/permissions');
const { assertRecordScope, scopeFilter } = require('../middleware/scope');
const { parsePagination, paginationMeta } = require('../utils/helpers');
const { parseDateOnly, formatDateOnly } = require('../utils/dates');
const { badRequest, notFound, forbidden } = require('../utils/errors');
const { audit } = require('../services/auditService');
const { createNotification } = require('../services/notifyService');

const router = express.Router();
const scopeOptions = { ownerFields: ['employee'], teamField: 'team' };
const REVIEWABLE = ['submitted', 'under_review'];

const loadForReview = async (req, id) => {
  const doc = await DailyWork.findById(id).populate('employee', 'name email');
  if (!doc) throw notFound('Daily work entry not found');
  assertRecordScope(req, doc, req.permScope, scopeOptions);
  if (req.permScope === 'own') throw forbidden('You cannot review your own submissions');
  if (String(doc.employee._id) === String(req.user._id) && req.user.role !== 'admin') {
    throw forbidden('You cannot review your own submission');
  }
  return doc;
};

const pushHistory = (doc, req, action, fromStatus, toStatus, comment) => {
  doc.history.push({
    at: new Date(), by: req.user._id, byName: req.user.name, action, fromStatus, toStatus, comment,
  });
};

router.get('/queue', requirePermission('reviews', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  const scope = scopeFilter(req, req.permScope, scopeOptions);
  if (scope.$or) filter.$or = scope.$or;
  else Object.assign(filter, scope);
  filter.status = req.query.status ? String(req.query.status) : { $in: REVIEWABLE };
  if (req.query.employee) filter.employee = String(req.query.employee);
  if (req.query.team) filter.team = String(req.query.team);
  if (req.query.from || req.query.to) {
    filter.workDate = {};
    if (req.query.from) filter.workDate.$gte = parseDateOnly(req.query.from);
    if (req.query.to) filter.workDate.$lte = parseDateOnly(req.query.to);
  }

  const [items, total, counts] = await Promise.all([
    DailyWork.find(filter)
      .populate('employee', 'name email role employeeCode team')
      .populate('team', 'name code')
      .populate('reviewedBy', 'name')
      .sort('-submittedAt')
      .skip(skip).limit(limit).lean(),
    DailyWork.countDocuments(filter),
    DailyWork.aggregate([
      {
        $match: scope.$or
          ? { $and: [{ $or: scope.$or }, { status: { $in: REVIEWABLE } }] }
          : { ...scope, status: { $in: REVIEWABLE } },
      },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ]);
  res.json({
    items,
    pagination: paginationMeta({ page, limit, total }),
    statusCounts: counts.reduce((acc, row) => { acc[row._id] = row.count; return acc; }, {}),
  });
}));

router.post('/:id/start', requirePermission('reviews', 'view'), asyncHandler(async (req, res) => {
  const doc = await loadForReview(req, req.params.id);
  if (!REVIEWABLE.includes(doc.status)) throw badRequest('Only submitted entries can be moved under review');
  if (doc.status === 'under_review') {
    res.json({ item: doc });
    return;
  }
  pushHistory(doc, req, 'review_started', doc.status, 'under_review', req.body.comment);
  doc.status = 'under_review';
  await doc.save();
  await audit(req, { action: 'update', module: 'reviews', entityId: doc._id, description: 'Started review of daily work' });
  res.json({ item: doc });
}));

router.post('/:id/approve', requirePermission('reviews', 'approve'), asyncHandler(async (req, res) => {
  const doc = await loadForReview(req, req.params.id);
  if (!REVIEWABLE.includes(doc.status)) throw badRequest('Only submitted or under-review entries can be approved');

  const fromStatus = doc.status;
  doc.status = 'approved';
  doc.reviewedBy = req.user._id;
  doc.reviewedAt = new Date();
  doc.reviewComment = req.body.comment;
  doc.rejectionReason = undefined;
  doc.correctionReason = undefined;
  pushHistory(doc, req, 'approved', fromStatus, 'approved', req.body.comment);
  await doc.save();

  await createNotification({
    user: doc.employee._id,
    title: 'Daily work approved',
    message: `${doc.totalApplications} applications for ${formatDateOnly(doc.workDate)} approved`,
    type: 'success',
    link: '#/daily-work',
  });
  await audit(req, { action: 'approve', module: 'reviews', entityId: doc._id, description: `Approved daily work for ${doc.employee.name}` });
  res.json({ item: doc });
}));

router.post('/:id/reject', requirePermission('reviews', 'reject'), asyncHandler(async (req, res) => {
  if (!req.body.reason) throw badRequest('A rejection reason is required');
  const doc = await loadForReview(req, req.params.id);
  if (!REVIEWABLE.includes(doc.status)) throw badRequest('Only submitted or under-review entries can be rejected');

  const fromStatus = doc.status;
  doc.status = 'rejected';
  doc.reviewedBy = req.user._id;
  doc.reviewedAt = new Date();
  doc.rejectionReason = req.body.reason;
  doc.reviewComment = req.body.comment;
  pushHistory(doc, req, 'rejected', fromStatus, 'rejected', req.body.reason);
  await doc.save();

  await createNotification({
    user: doc.employee._id,
    title: 'Daily work rejected',
    message: req.body.reason,
    type: 'error',
    link: '#/daily-work',
  });
  await audit(req, { action: 'reject', module: 'reviews', entityId: doc._id, description: `Rejected daily work for ${doc.employee.name}` });
  res.json({ item: doc });
}));

router.post('/:id/request-correction', requirePermission('reviews', 'reject'), asyncHandler(async (req, res) => {
  if (!req.body.reason) throw badRequest('A correction reason is required');
  const doc = await loadForReview(req, req.params.id);
  if (!REVIEWABLE.includes(doc.status)) throw badRequest('Only submitted or under-review entries can request correction');

  const fromStatus = doc.status;
  doc.status = 'correction_requested';
  doc.reviewedBy = req.user._id;
  doc.reviewedAt = new Date();
  doc.correctionReason = req.body.reason;
  doc.reviewComment = req.body.comment;
  pushHistory(doc, req, 'correction_requested', fromStatus, 'correction_requested', req.body.reason);
  await doc.save();

  await createNotification({
    user: doc.employee._id,
    title: 'Correction requested',
    message: req.body.reason,
    type: 'warning',
    link: '#/daily-work',
  });
  await audit(req, { action: 'request_correction', module: 'reviews', entityId: doc._id, description: `Requested correction from ${doc.employee.name}` });
  res.json({ item: doc });
}));

router.get('/:id/history', requirePermission('reviews', 'view'), asyncHandler(async (req, res) => {
  const doc = await DailyWork.findById(req.params.id)
    .select('employee team status history evidence')
    .populate('history.by', 'name role')
    .lean();
  if (!doc) throw notFound('Daily work entry not found');
  assertRecordScope(req, doc, req.permScope, scopeOptions);
  res.json({ item: doc });
}));

module.exports = router;
