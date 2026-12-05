const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { FollowUp } = require('../models/FollowUp');
const { createCrudRouter } = require('../utils/crudFactory');
const { requirePermission } = require('../middleware/permissions');
const { assertRecordScope } = require('../middleware/scope');
const { notFound, badRequest } = require('../utils/errors');
const { audit } = require('../services/auditService');

const router = express.Router();

router.post('/:id/complete', requirePermission('followups', 'edit'), asyncHandler(async (req, res) => {
  const followUp = await FollowUp.findById(req.params.id);
  if (!followUp) throw notFound('Follow-up not found');
  assertRecordScope(req, followUp, req.permScope, { ownerFields: ['owner', 'createdBy'], teamField: 'team' });
  if (followUp.status === 'completed') throw badRequest('This follow-up is already completed');

  followUp.status = 'completed';
  followUp.completedAt = new Date();
  followUp.outcome = req.body.outcome;
  await followUp.save();
  await audit(req, { action: 'update', module: 'followups', entityId: followUp._id, description: `Completed follow-up for ${followUp.leadName}` });
  res.json({ item: followUp });
}));

router.use('/', createCrudRouter({
  model: FollowUp,
  moduleKey: 'followups',
  label: 'follow-up',
  searchFields: ['leadName', 'company', 'contactEmail', 'contactPhone'],
  sortFields: ['leadName', 'dueDate', 'status', 'priority', 'createdAt'],
  filterFields: { status: 'string', priority: 'string', channel: 'string', team: 'id', owner: 'id' },
  ownerFields: ['owner', 'createdBy'],
  populate: [
    { path: 'owner', select: 'name email' },
    { path: 'team', select: 'name code' },
  ],
  createFields: ['leadName', 'company', 'contactEmail', 'contactPhone', 'dueDate', 'status', 'priority', 'channel', 'notes', 'team', 'owner'],
  updateFields: ['leadName', 'company', 'contactEmail', 'contactPhone', 'dueDate', 'status', 'priority', 'channel', 'notes', 'outcome', 'team', 'owner'],
  onUpdate: async ({ payload }) => {
    if (payload.status === 'completed' && !payload.completedAt) payload.completedAt = new Date();
    if (payload.status && payload.status !== 'completed') payload.completedAt = null;
  },
}));

module.exports = router;
