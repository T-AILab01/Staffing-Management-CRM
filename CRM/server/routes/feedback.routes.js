const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { InterviewFeedback } = require('../models/InterviewFeedback');
const { Interview } = require('../models/Interview');
const { requirePermission } = require('../middleware/permissions');
const { refId } = require('../middleware/scope');
const { parsePagination, paginationMeta, sanitizeSort } = require('../utils/helpers');
const { badRequest, notFound, conflict, forbidden } = require('../utils/errors');
const { audit } = require('../services/auditService');
const { createNotification } = require('../services/notifyService');

const router = express.Router();

const inScope = (req, doc) => {
  if (req.permScope === 'all') return true;
  if (req.permScope === 'team') return (req.teamIds || []).some((id) => String(id) === String(refId(doc.team)));
  if (req.permScope === 'own') return String(refId(doc.interviewer)) === String(req.user._id);
  return false;
};

const scopeQuery = (req) => {
  if (req.permScope === 'all') return {};
  if (req.permScope === 'team') return { team: { $in: req.teamIds || [] } };
  return { interviewer: req.user._id };
};

router.get('/', requirePermission('feedback', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { ...scopeQuery(req) };
  if (req.query.interview) filter.interview = String(req.query.interview);
  if (req.query.candidate) filter.candidate = String(req.query.candidate);
  if (req.query.recommendation) filter.recommendation = String(req.query.recommendation);
  const sort = sanitizeSort(req.query.sort, ['rating', 'createdAt', 'recommendation'], '-createdAt');
  const [items, total] = await Promise.all([
    InterviewFeedback.find(filter)
      .populate('interview', 'round scheduledAt status')
      .populate('candidate', 'firstName lastName email')
      .populate('interviewer', 'name email')
      .sort(sort).skip(skip).limit(limit).lean(),
    InterviewFeedback.countDocuments(filter),
  ]);
  res.json({ items, pagination: paginationMeta({ page, limit, total }) });
}));

router.get('/:id', requirePermission('feedback', 'view'), asyncHandler(async (req, res) => {
  const feedback = await InterviewFeedback.findById(req.params.id)
    .populate('interview').populate('candidate').populate('interviewer', 'name email').lean();
  if (!feedback) throw notFound('Feedback not found');
  if (!inScope(req, feedback)) throw forbidden('This feedback is outside your scope');
  res.json({ item: feedback });
}));

router.post('/', requirePermission('feedback', 'create'), asyncHandler(async (req, res) => {
  const { interview: interviewId, rating, recommendation } = req.body;
  if (!interviewId || !rating || !recommendation) throw badRequest('Interview, rating and recommendation are required');
  if (Number(rating) < 1 || Number(rating) > 5) throw badRequest('Rating must be between 1 and 5');

  const interview = await Interview.findById(interviewId).populate('candidate', 'firstName lastName').lean();
  if (!interview) throw badRequest('Interview not found');
  const allowed = req.permScope === 'all'
    || (req.permScope === 'team' && (req.teamIds || []).some((id) => String(id) === String(interview.team)))
    || (req.permScope === 'own' && (String(interview.createdBy) === String(req.user._id)
      || (interview.interviewers || []).some((id) => String(id) === String(req.user._id))));
  if (!allowed) throw forbidden('This interview is outside your scope');

  let interviewer = req.user._id;
  if (req.permScope === 'all' && req.body.interviewer) interviewer = req.body.interviewer;

  const duplicate = await InterviewFeedback.findOne({ interview: interviewId, interviewer }).lean();
  if (duplicate) throw conflict('You have already submitted feedback for this interview');

  const feedback = await InterviewFeedback.create({
    interview: interviewId,
    candidate: interview.candidate._id,
    interviewer,
    rating: Number(rating),
    technicalScore: req.body.technicalScore,
    communicationScore: req.body.communicationScore,
    recommendation,
    strengths: req.body.strengths,
    weaknesses: req.body.weaknesses,
    comments: req.body.comments,
    team: interview.team,
    createdBy: req.user._id,
  });

  if (interview.createdBy && String(interview.createdBy) !== String(req.user._id)) {
    await createNotification({
      user: interview.createdBy,
      title: 'Interview feedback submitted',
      message: `${interview.candidate.firstName} ${interview.candidate.lastName} — rating ${rating}/5`,
      type: 'success',
      link: '#/feedback',
    });
  }
  await audit(req, { action: 'create', module: 'feedback', entityId: feedback._id, description: `Submitted interview feedback (${recommendation})` });
  res.status(201).json({ item: feedback });
}));

router.put('/:id', requirePermission('feedback', 'edit'), asyncHandler(async (req, res) => {
  const feedback = await InterviewFeedback.findById(req.params.id);
  if (!feedback) throw notFound('Feedback not found');
  if (!inScope(req, feedback)) throw forbidden('This feedback is outside your scope');
  ['rating', 'technicalScore', 'communicationScore', 'recommendation', 'strengths', 'weaknesses', 'comments'].forEach((field) => {
    if (req.body[field] !== undefined) feedback[field] = req.body[field];
  });
  await feedback.save();
  await audit(req, { action: 'update', module: 'feedback', entityId: feedback._id, description: 'Updated interview feedback' });
  res.json({ item: feedback });
}));

router.delete('/:id', requirePermission('feedback', 'delete'), asyncHandler(async (req, res) => {
  const feedback = await InterviewFeedback.findById(req.params.id);
  if (!feedback) throw notFound('Feedback not found');
  if (!inScope(req, feedback)) throw forbidden('This feedback is outside your scope');
  await feedback.deleteOne();
  await audit(req, { action: 'delete', module: 'feedback', entityId: feedback._id, description: 'Deleted interview feedback' });
  res.json({ ok: true });
}));

module.exports = router;
