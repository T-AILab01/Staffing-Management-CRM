const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { Candidate } = require('../models/Candidate');
const { Application } = require('../models/Application');
const { Interview } = require('../models/Interview');
const { InterviewFeedback } = require('../models/InterviewFeedback');
const { requirePermission } = require('../middleware/permissions');
const { scopeFilter, assertRecordScope } = require('../middleware/scope');
const { parsePagination, paginationMeta, sanitizeSort, escapeRegex } = require('../utils/helpers');
const { badRequest, notFound, conflict, forbidden } = require('../utils/errors');
const { evidenceUpload: _unused, resumeUpload, resolveStoredFile, removeStoredFile, fileMeta, safeOriginalName } = require('../middleware/upload');
const { audit } = require('../services/auditService');
const config = require('../config/env');
const fs = require('fs');
const path = require('path');

const router = express.Router();
const OWNER_FIELDS = ['owner', 'createdBy'];

const scopeOptions = { ownerFields: OWNER_FIELDS, teamField: 'team' };

router.get('/', requirePermission('candidates', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  const scope = scopeFilter(req, req.permScope, scopeOptions);
  if (scope.$or) filter.$or = scope.$or;
  else Object.assign(filter, scope);
  if (req.query.status) filter.status = String(req.query.status);
  if (req.query.source) filter.source = String(req.query.source);
  if (req.query.team) filter.team = String(req.query.team);
  if (req.query.q) {
    const rx = new RegExp(escapeRegex(String(req.query.q).slice(0, 80)), 'i');
    filter.$and = (filter.$and || []).concat([{
      $or: [{ firstName: rx }, { lastName: rx }, { email: rx }, { skills: rx }, { currentCompany: rx }],
    }]);
  }
  const sort = sanitizeSort(req.query.sort, ['firstName', 'lastName', 'email', 'status', 'experienceYears', 'createdAt'], '-createdAt');
  const [items, total] = await Promise.all([
    Candidate.find(filter)
      .populate('owner', 'name email')
      .populate('team', 'name code')
      .sort(sort).skip(skip).limit(limit).lean(),
    Candidate.countDocuments(filter),
  ]);
  res.json({ items, pagination: paginationMeta({ page, limit, total }) });
}));

router.get('/:id', requirePermission('candidates', 'view'), asyncHandler(async (req, res) => {
  const candidate = await Candidate.findById(req.params.id)
    .populate('owner', 'name email').populate('team', 'name code').lean();
  if (!candidate) throw notFound('Candidate not found');
  assertRecordScope(req, candidate, req.permScope, scopeOptions);
  res.json({ item: candidate });
}));

router.get('/:id/details', requirePermission('candidates', 'view'), asyncHandler(async (req, res) => {
  const candidate = await Candidate.findById(req.params.id)
    .populate('owner', 'name email').populate('team', 'name code').lean();
  if (!candidate) throw notFound('Candidate not found');
  assertRecordScope(req, candidate, req.permScope, scopeOptions);

  const [applications, interviews, feedback] = await Promise.all([
    Application.find({ candidate: candidate._id })
      .populate('job', 'title status location client')
      .populate('assignedTo', 'name email')
      .sort('-appliedAt').lean(),
    Interview.find({ candidate: candidate._id })
      .populate('interviewers', 'name email')
      .populate('job', 'title')
      .sort('-scheduledAt').lean(),
    InterviewFeedback.find({ candidate: candidate._id })
      .populate('interviewer', 'name email')
      .populate('interview', 'round scheduledAt')
      .sort('-createdAt').lean(),
  ]);
  res.json({ item: { ...candidate, applications, interviews, feedback } });
}));

router.post('/', requirePermission('candidates', 'create'), asyncHandler(async (req, res) => {
  const { firstName, lastName, email } = req.body;
  if (!firstName || !lastName || !email) throw badRequest('First name, last name and email are required');
  const normalizedEmail = String(email).toLowerCase().trim();
  const exists = await Candidate.findOne({ email: normalizedEmail }).lean();
  if (exists) throw conflict('A candidate with this email already exists');

  const payload = {
    firstName: String(firstName).trim(),
    lastName: String(lastName).trim(),
    email: normalizedEmail,
    phone: req.body.phone,
    location: req.body.location,
    currentCompany: req.body.currentCompany,
    experienceYears: req.body.experienceYears || 0,
    skills: Array.isArray(req.body.skills) ? req.body.skills : String(req.body.skills || '').split(',').map((s) => s.trim()).filter(Boolean),
    source: req.body.source || 'other',
    status: req.body.status || 'active',
    notes: req.body.notes,
    owner: req.body.owner || req.user._id,
    createdBy: req.user._id,
  };
  if (req.permScope !== 'all') {
    payload.team = req.user.team || (req.teamIds && req.teamIds[0]) || null;
    payload.owner = req.user._id;
  } else {
    payload.team = req.body.team || req.user.team || null;
  }

  const candidate = await Candidate.create(payload);
  await audit(req, { action: 'create', module: 'candidates', entityId: candidate._id, description: `Created candidate ${candidate.firstName} ${candidate.lastName}` });
  res.status(201).json({ item: candidate });
}));

router.put('/:id', requirePermission('candidates', 'edit'), asyncHandler(async (req, res) => {
  const candidate = await Candidate.findById(req.params.id);
  if (!candidate) throw notFound('Candidate not found');
  assertRecordScope(req, candidate, req.permScope, scopeOptions);

  const fields = ['firstName', 'lastName', 'phone', 'location', 'currentCompany', 'experienceYears', 'source', 'status', 'notes'];
  fields.forEach((field) => {
    if (req.body[field] !== undefined) candidate[field] = req.body[field];
  });
  if (req.body.skills !== undefined) {
    candidate.skills = Array.isArray(req.body.skills)
      ? req.body.skills
      : String(req.body.skills || '').split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (req.body.email && String(req.body.email).toLowerCase() !== candidate.email) {
    if (req.permScope !== 'all') throw forbidden('Only Admin or HR can change a candidate email');
    const clash = await Candidate.findOne({ email: String(req.body.email).toLowerCase(), _id: { $ne: candidate._id } }).lean();
    if (clash) throw conflict('Another candidate uses this email');
    candidate.email = String(req.body.email).toLowerCase().trim();
  }
  if (req.body.owner !== undefined && req.permScope === 'all') candidate.owner = req.body.owner;
  if (req.body.team !== undefined && req.permScope === 'all') candidate.team = req.body.team;

  await candidate.save();
  await audit(req, { action: 'update', module: 'candidates', entityId: candidate._id, description: `Updated candidate ${candidate.firstName} ${candidate.lastName}` });
  res.json({ item: candidate });
}));

router.delete('/:id', requirePermission('candidates', 'delete'), asyncHandler(async (req, res) => {
  const candidate = await Candidate.findById(req.params.id);
  if (!candidate) throw notFound('Candidate not found');
  assertRecordScope(req, candidate, req.permScope, scopeOptions);
  const appCount = await Application.countDocuments({ candidate: candidate._id });
  if (appCount > 0) throw badRequest('Remove the candidate applications before deleting this candidate');
  if (candidate.resume && candidate.resume.storedName) removeStoredFile(config.resumeDir, candidate.resume.storedName);
  await candidate.deleteOne();
  await audit(req, { action: 'delete', module: 'candidates', entityId: candidate._id, description: `Deleted candidate ${candidate.firstName} ${candidate.lastName}` });
  res.json({ ok: true });
}));

router.post('/:id/resume', requirePermission('candidates', 'upload'), resumeUpload, asyncHandler(async (req, res) => {
  if (!req.file) throw badRequest('A resume file is required');
  const candidate = await Candidate.findById(req.params.id);
  if (!candidate) {
    removeStoredFile(config.resumeDir, req.file.filename);
    throw notFound('Candidate not found');
  }
  try {
    assertRecordScope(req, candidate, req.permScope, scopeOptions);
  } catch (err) {
    removeStoredFile(config.resumeDir, req.file.filename);
    throw err;
  }

  if (candidate.resume && candidate.resume.storedName) removeStoredFile(config.resumeDir, candidate.resume.storedName);
  candidate.resume = { ...fileMeta(req.file), uploadedBy: req.user._id, uploadedAt: new Date() };
  await candidate.save();
  await audit(req, { action: 'upload', module: 'candidates', entityId: candidate._id, description: `Uploaded resume for ${candidate.firstName} ${candidate.lastName}`, meta: { file: req.file.filename } });
  res.json({ item: candidate, resume: candidate.resume });
}));

router.get('/:id/resume', requirePermission('candidates', 'download'), asyncHandler(async (req, res) => {
  const candidate = await Candidate.findById(req.params.id).select('firstName lastName resume owner createdBy team').lean();
  if (!candidate) throw notFound('Candidate not found');
  assertRecordScope(req, candidate, req.permScope, scopeOptions);
  if (!candidate.resume || !candidate.resume.storedName) throw notFound('No resume uploaded for this candidate');

  const fullPath = resolveStoredFile(config.resumeDir, candidate.resume.storedName);
  if (!fullPath) throw notFound('Resume file is no longer available');

  await audit(req, { action: 'download', module: 'candidates', entityId: candidate._id, description: `Downloaded resume for ${candidate.firstName} ${candidate.lastName}` });
  res.setHeader('Content-Type', candidate.resume.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${safeOriginalName(candidate.resume.originalName)}"`);
  fs.createReadStream(fullPath).pipe(res);
}));

router.delete('/:id/resume', requirePermission('candidates', 'edit'), asyncHandler(async (req, res) => {
  const candidate = await Candidate.findById(req.params.id);
  if (!candidate) throw notFound('Candidate not found');
  assertRecordScope(req, candidate, req.permScope, scopeOptions);
  if (candidate.resume && candidate.resume.storedName) removeStoredFile(config.resumeDir, candidate.resume.storedName);
  candidate.resume = undefined;
  await candidate.save();
  await audit(req, { action: 'delete', module: 'candidates', entityId: candidate._id, description: 'Removed candidate resume' });
  res.json({ ok: true });
}));

module.exports = router;
