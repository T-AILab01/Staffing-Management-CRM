const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { SupportTicket } = require('../models/SupportTicket');
const { User } = require('../models/User');
const { createCrudRouter } = require('../utils/crudFactory');
const { requirePermission } = require('../middleware/permissions');
const { assertRecordScope } = require('../middleware/scope');
const { notFound, badRequest, forbidden } = require('../utils/errors');
const { audit } = require('../services/auditService');
const { createNotification } = require('../services/notifyService');

const router = express.Router();

router.post('/:id/assign', requirePermission('support', 'assign'), asyncHandler(async (req, res) => {
  const ticket = await SupportTicket.findById(req.params.id);
  if (!ticket) throw notFound('Ticket not found');
  assertRecordScope(req, ticket, req.permScope, { ownerFields: ['assignedTo', 'createdBy'], teamField: 'team' });
  if (!req.body.assignedTo) throw badRequest('assignedTo is required');

  const assignee = await User.findById(req.body.assignedTo).select('name email team isActive').lean();
  if (!assignee || !assignee.isActive) throw badRequest('Selected assignee is not active');
  if (req.permScope === 'team' && !(req.teamIds || []).some((id) => String(id) === String(assignee.team))) {
    throw forbidden('You can only assign tickets within your team');
  }

  ticket.assignedTo = assignee._id;
  if (ticket.status === 'open') ticket.status = 'in_progress';
  await ticket.save();
  await createNotification({
    user: assignee._id,
    title: 'Support ticket assigned',
    message: `${ticket.ticketNumber}: ${ticket.subject}`,
    type: 'info',
    link: '#/support',
  });
  await audit(req, { action: 'assign', module: 'support', entityId: ticket._id, description: `Assigned ticket ${ticket.ticketNumber} to ${assignee.name}` });
  res.json({ item: ticket });
}));

router.use('/', createCrudRouter({
  model: SupportTicket,
  moduleKey: 'support',
  label: 'ticket',
  searchFields: ['ticketNumber', 'subject', 'description'],
  sortFields: ['ticketNumber', 'priority', 'status', 'createdAt'],
  filterFields: { status: 'string', priority: 'string', category: 'string', assignedTo: 'id', team: 'id' },
  ownerFields: ['requester', 'createdBy', 'assignedTo'],
  populate: [
    { path: 'requester', select: 'name email' },
    { path: 'assignedTo', select: 'name email' },
    { path: 'team', select: 'name code' },
  ],
  createFields: ['subject', 'description', 'category', 'priority', 'status', 'assignedTo', 'resolution', 'team'],
  updateFields: ['subject', 'description', 'category', 'priority', 'status', 'assignedTo', 'resolution', 'team'],
  onCreate: async ({ payload, req }) => {
    payload.requester = req.user._id;
    payload.createdBy = req.user._id;
  },
  onUpdate: async ({ payload }) => {
    if (payload.status === 'resolved') payload.resolvedAt = new Date();
    if (payload.status && payload.status !== 'resolved') payload.resolvedAt = null;
  },
}));

module.exports = router;
