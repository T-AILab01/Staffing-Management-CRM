const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { Interview } = require('../models/Interview');
const { Candidate } = require('../models/Candidate');
const { Job } = require('../models/Job');
const { User } = require('../models/User');
const { requirePermission } = require('../middleware/permissions');
const { refId } = require('../middleware/scope');
const { parsePagination, paginationMeta, sanitizeSort, escapeRegex } = require('../utils/helpers');
const { badRequest, notFound, forbidden } = require('../utils/errors');
const { audit } = require('../services/auditService');
const { notifyMany } = require('../services/notifyService');

const router = express.Router();

const inScope = (req, doc) => {
  if (req.permScope === 'all') return true;
  if (req.permScope === 'team') return (req.teamIds || []).some((id) => String(id) === String(refId(doc.team)));
  if (req.permScope === 'own') {
    return String(doc.createdBy) === String(req.user._id)
      || (doc.interviewers || []).some((id) => String(refId(id)) === String(req.user._id));
  }
  return false;
};

const scopeQuery = (req) => {
  if (req.permScope === 'all') return {};
  if (req.permScope === 'team') return { team: { $in: req.teamIds || [] } };
  return { $or: [{ createdBy: req.user._id }, { interviewers: req.user._id }] };
};

const validatePeople = async (interviewerIds) => {
  if (!interviewerIds.length) return [];
  const users = await User.find({ _id: { $in: interviewerIds }, isActive: true }).select('_id role').lean();
  if (users.length !== interviewerIds.length) throw badRequest('One or more interviewers are invalid or inactive');
  return users.map((u) => u._id);
};

router.get('/', requirePermission('interviews', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { ...scopeQuery(req) };
  if (req.query.status) filter.status = String(req.query.status);
  if (req.query.candidate) filter.candidate = String(req.query.candidate);
  if (req.query.job) filter.job = String(req.query.job);
  if (req.query.from || req.query.to) {
    filter.scheduledAt = {};
    if (req.query.from) filter.scheduledAt.$gte = new Date(`${req.query.from}T00:00:00.000Z`);
    if (req.query.to) filter.scheduledAt.$lte = new Date(`${req.query.to}T23:59:59.999Z`);
  }
  if (req.query.q) {
    const rx = new RegExp(escapeRegex(String(req.query.q).slice(0, 80)), 'i');
    const candidateIds = await Candidate.find({ $or: [{ firstName: rx }, { lastName: rx }, { email: rx }] }).select('_id').lean();
    filter.candidate = { $in: candidateIds.map((c) => c._id) };
  }
  const sort = sanitizeSort(req.query.sort, ['scheduledAt', 'status', 'createdAt'], 'scheduledAt');
  const [items, total] = await Promise.all([
    Interview.find(filter)
      .populate('candidate', 'firstName lastName email phone')
      .populate('job', 'title')
      .populate('interviewers', 'name email')
      .populate('team', 'name code')
      .sort(sort).skip(skip).limit(limit).lean(),
    Interview.countDocuments(filter),
  ]);
  res.json({ items, pagination: paginationMeta({ page, limit, total }) });
}));

router.get('/:id', requirePermission('interviews', 'view'), asyncHandler(async (req, res) => {
  const interview = await Interview.findById(req.params.id)
    .populate('candidate').populate('job').populate('interviewers', 'name email').lean();
  if (!interview) throw notFound('Interview not found');
  if (!inScope(req, interview)) throw forbidden('This interview is outside your scope');
  res.json({ item: interview });
}));

router.post('/', requirePermission('interviews', 'create'), asyncHandler(async (req, res) => {
  const { candidate: candidateId, job: jobId, scheduledAt } = req.body;
  if (!candidateId || !scheduledAt) throw badRequest('Candidate and scheduled date are required');
  const candidate = await Candidate.findById(candidateId).lean();
  if (!candidate) throw badRequest('Candidate not found');
  const candidateAllowed = req.permScope === 'all'
    || (req.permScope === 'team' && (req.teamIds || []).some((id) => String(id) === String(refId(candidate.team))))
    || (req.permScope === 'own' && String(refId(candidate.owner)) === String(req.user._id));
  if (!candidateAllowed) throw forbidden('This candidate is outside your scope');
  const job = jobId ? await Job.findById(jobId).lean() : null;
  if (jobId && !job) throw badRequest('Job not found');

  const scheduled = new Date(scheduledAt);
  if (Number.isNaN(scheduled.getTime())) throw badRequest('Invalid interview date');

  let interviewers = Array.isArray(req.body.interviewers)
    ? req.body.interviewers.filter(Boolean)
    : [req.body.interviewers].filter(Boolean);
  if (req.permScope === 'own' && !interviewers.includes(String(req.user._id))) interviewers.push(req.user._id);
  interviewers = await validatePeople(interviewers);

  const interview = await Interview.create({
    candidate: candidateId,
    job: jobId || undefined,
    application: req.body.application || undefined,
    round: req.body.round || 'Round 1',
    interviewers,
    scheduledAt: scheduled,
    durationMinutes: req.body.durationMinutes || 45,
    mode: ['video', 'phone', 'onsite'].includes(req.body.mode) ? req.body.mode : 'video',
    location: req.body.location,
    status: 'scheduled',
    notes: req.body.notes,
    team: req.user.team || candidate.team || (job && job.team) || null,
    createdBy: req.user._id,
  });

  await notifyMany(interviewers, {
    title: 'Interview scheduled',
    message: `${candidate.firstName} ${candidate.lastName} — ${scheduled.toISOString().slice(0, 16).replace('T', ' ')}`,
    type: 'info',
    link: '#/interviews',
  });
  await audit(req, { action: 'create', module: 'interviews', entityId: interview._id, description: `Scheduled interview with ${candidate.firstName} ${candidate.lastName}` });
  res.status(201).json({ item: interview });
}));

router.put('/:id', requirePermission('interviews', 'edit'), asyncHandler(async (req, res) => {
  const interview = await Interview.findById(req.params.id);
  if (!interview) throw notFound('Interview not found');
  if (!inScope(req, interview)) throw forbidden('This interview is outside your scope');

  if (req.body.scheduledAt !== undefined) {
    const scheduled = new Date(req.body.scheduledAt);
    if (Number.isNaN(scheduled.getTime())) throw badRequest('Invalid interview date');
    interview.scheduledAt = scheduled;
  }
  ['round', 'durationMinutes', 'mode', 'location', 'status', 'notes'].forEach((field) => {
    if (req.body[field] !== undefined) interview[field] = req.body[field];
  });
  if (req.body.interviewers !== undefined && req.permScope === 'all') {
    interview.interviewers = await validatePeople(Array.isArray(req.body.interviewers) ? req.body.interviewers : []);
  }
  await interview.save();
  await audit(req, { action: 'update', module: 'interviews', entityId: interview._id, description: `Updated interview (${interview.status})` });
  res.json({ item: interview });
}));

router.delete('/:id', requirePermission('interviews', 'delete'), asyncHandler(async (req, res) => {
  const interview = await Interview.findById(req.params.id);
  if (!interview) throw notFound('Interview not found');
  if (!inScope(req, interview)) throw forbidden('This interview is outside your scope');
  await interview.deleteOne();
  await audit(req, { action: 'delete', module: 'interviews', entityId: interview._id, description: 'Deleted interview' });
  res.json({ ok: true });
}));

module.exports = router;
