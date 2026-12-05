const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { Application } = require('../models/Application');
const { Candidate } = require('../models/Candidate');
const { Job } = require('../models/Job');
const { User } = require('../models/User');
const { requirePermission } = require('../middleware/permissions');
const { scopeFilter, assertRecordScope } = require('../middleware/scope');
const { parsePagination, paginationMeta, sanitizeSort, escapeRegex } = require('../utils/helpers');
const { badRequest, notFound, conflict, forbidden } = require('../utils/errors');
const { audit } = require('../services/auditService');
const { createNotification } = require('../services/notifyService');

const router = express.Router();
const OWNER_FIELDS = ['assignedTo', 'createdBy', 'recruiter'];
const scopeOptions = { ownerFields: OWNER_FIELDS, teamField: 'team' };
const STAGES = ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn'];

router.get('/', requirePermission('applications', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  const scope = scopeFilter(req, req.permScope, scopeOptions);
  if (scope.$or) filter.$or = scope.$or;
  else Object.assign(filter, scope);
  if (req.query.stage) filter.stage = String(req.query.stage);
  if (req.query.job) filter.job = String(req.query.job);
  if (req.query.candidate) filter.candidate = String(req.query.candidate);
  if (req.query.assignedTo) filter.assignedTo = String(req.query.assignedTo);
  if (req.query.q) {
    const rx = new RegExp(escapeRegex(String(req.query.q).slice(0, 80)), 'i');
    const candidateIds = await Candidate.find({ $or: [{ firstName: rx }, { lastName: rx }, { email: rx }] }).select('_id').lean();
    filter.$and = (filter.$and || []).concat([{ candidate: { $in: candidateIds.map((c) => c._id) } }]);
  }
  const sort = sanitizeSort(req.query.sort, ['stage', 'appliedAt', 'createdAt'], '-appliedAt');
  const [items, total] = await Promise.all([
    Application.find(filter)
      .populate('candidate', 'firstName lastName email phone skills resume')
      .populate({ path: 'job', select: 'title status location client', populate: { path: 'client', select: 'name company' } })
      .populate('assignedTo', 'name email')
      .populate('team', 'name code')
      .sort(sort).skip(skip).limit(limit).lean(),
    Application.countDocuments(filter),
  ]);
  res.json({ items, pagination: paginationMeta({ page, limit, total }) });
}));

router.get('/:id', requirePermission('applications', 'view'), asyncHandler(async (req, res) => {
  const application = await Application.findById(req.params.id)
    .populate('candidate').populate('job').populate('assignedTo', 'name email')
    .populate('statusHistory.by', 'name').lean();
  if (!application) throw notFound('Application not found');
  assertRecordScope(req, application, req.permScope, scopeOptions);
  res.json({ item: application });
}));

router.post('/', requirePermission('applications', 'create'), asyncHandler(async (req, res) => {
  const { candidate: candidateId, job: jobId } = req.body;
  if (!candidateId || !jobId) throw badRequest('Candidate and job are required');
  const [candidate, job] = await Promise.all([
    Candidate.findById(candidateId).lean(),
    Job.findById(jobId).lean(),
  ]);
  if (!candidate) throw badRequest('Candidate not found');
  if (!job) throw badRequest('Job not found');
  if (req.permScope === 'own' && !['owner', 'createdBy'].some((f) => String(candidate[f]) === String(req.user._id))) {
    throw forbidden('You can only create applications for candidates you own');
  }
  const duplicate = await Application.findOne({ candidate: candidateId, job: jobId }).lean();
  if (duplicate) throw conflict('An application already exists for this candidate and job');

  let assignedTo = req.body.assignedTo || null;
  if (req.permScope === 'own') assignedTo = req.user._id;
  if (assignedTo && req.permScope === 'team') {
    const assignee = await User.findById(assignedTo).select('team role').lean();
    if (!assignee || !(req.teamIds || []).some((id) => String(id) === String(assignee.team))) {
      throw forbidden('You can only assign applications within your team');
    }
  }

  const application = await Application.create({
    candidate: candidateId,
    job: jobId,
    stage: STAGES.includes(req.body.stage) ? req.body.stage : 'applied',
    source: req.body.source || (candidate.source === 'linkedin' ? 'company' : 'other'),
    appliedAt: req.body.appliedAt ? new Date(req.body.appliedAt) : new Date(),
    assignedTo,
    recruiter: req.body.recruiter || req.user._id,
    expectedSalary: req.body.expectedSalary,
    notes: req.body.notes,
    team: req.user.team || candidate.team || job.team || null,
    createdBy: req.user._id,
    statusHistory: [{ at: new Date(), by: req.user._id, to: req.body.stage || 'applied', note: 'Application created' }],
  });

  if (assignedTo && String(assignedTo) !== String(req.user._id)) {
    await createNotification({
      user: assignedTo,
      title: 'Application assigned',
      message: `${candidate.firstName} ${candidate.lastName} — ${job.title}`,
      type: 'info',
      link: '#/applications',
    });
  }
  await audit(req, {
    action: 'create', module: 'applications', entityId: application._id,
    description: `Created application for ${candidate.firstName} ${candidate.lastName} on ${job.title}`,
  });
  res.status(201).json({ item: application });
}));

router.put('/:id', requirePermission('applications', 'edit'), asyncHandler(async (req, res) => {
  const application = await Application.findById(req.params.id);
  if (!application) throw notFound('Application not found');
  assertRecordScope(req, application, req.permScope, scopeOptions);

  if (req.body.stage !== undefined && req.body.stage !== application.stage) {
    if (!STAGES.includes(req.body.stage)) throw badRequest('Invalid application stage');
    application.statusHistory.push({
      at: new Date(), by: req.user._id, from: application.stage, to: req.body.stage, note: req.body.stageNote,
    });
    application.stage = req.body.stage;
  }
  ['source', 'expectedSalary', 'notes'].forEach((field) => {
    if (req.body[field] !== undefined) application[field] = req.body[field];
  });
  if (req.body.assignedTo !== undefined) {
    if (req.permScope !== 'all') throw forbidden('Only users with All scope can reassign applications');
    application.assignedTo = req.body.assignedTo || null;
  }
  if (req.body.recruiter !== undefined && req.permScope === 'all') application.recruiter = req.body.recruiter;

  await application.save();
  await audit(req, { action: 'update', module: 'applications', entityId: application._id, description: `Updated application stage to ${application.stage}` });
  res.json({ item: application });
}));

router.post('/:id/assign', requirePermission('applications', 'assign'), asyncHandler(async (req, res) => {
  const application = await Application.findById(req.params.id).populate('candidate', 'firstName lastName');
  if (!application) throw notFound('Application not found');
  assertRecordScope(req, application, req.permScope, scopeOptions);
  if (!req.body.assignedTo) throw badRequest('assignedTo is required');

  const assignee = await User.findById(req.body.assignedTo).select('name team isActive role').lean();
  if (!assignee || !assignee.isActive) throw badRequest('Selected assignee is not active');
  if (req.permScope === 'team' && !(req.teamIds || []).some((id) => String(id) === String(assignee.team))) {
    throw forbidden('You can only assign within your team');
  }

  application.assignedTo = assignee._id;
  await application.save();
  await createNotification({
    user: assignee._id,
    title: 'Application assigned',
    message: `${application.candidate.firstName} ${application.candidate.lastName}`,
    type: 'info',
    link: '#/applications',
  });
  await audit(req, { action: 'assign', module: 'applications', entityId: application._id, description: `Assigned application to ${assignee.name}` });
  res.json({ item: application });
}));

router.delete('/:id', requirePermission('applications', 'delete'), asyncHandler(async (req, res) => {
  const application = await Application.findById(req.params.id);
  if (!application) throw notFound('Application not found');
  assertRecordScope(req, application, req.permScope, scopeOptions);
  await application.deleteOne();
  await audit(req, { action: 'delete', module: 'applications', entityId: application._id, description: 'Deleted application' });
  res.json({ ok: true });
}));

module.exports = router;
