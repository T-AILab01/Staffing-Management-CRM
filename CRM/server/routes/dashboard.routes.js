const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { User } = require('../models/User');
const { Team } = require('../models/Team');
const { Client } = require('../models/Client');
const { Job } = require('../models/Job');
const { Candidate } = require('../models/Candidate');
const { Application } = require('../models/Application');
const { Interview } = require('../models/Interview');
const { Leave } = require('../models/Leave');
const { SupportTicket } = require('../models/SupportTicket');
const { FollowUp } = require('../models/FollowUp');
const { DailyWork } = require('../models/DailyWork');
const { Attendance } = require('../models/Attendance');
const { requirePermission } = require('../middleware/permissions');
const { getScope } = require('../services/permissionService');
const { buildProductivityOverview } = require('../services/productivityService');
const { parseDateOnly, formatDateOnly, addDays } = require('../utils/dates');

const router = express.Router();

const scopedQuery = (req, scope, ownerFields, teamField = 'team') => {
  if (scope === 'all') return {};
  if (scope === 'team') return { [teamField]: { $in: req.teamIds || [] } };
  if (scope === 'own') return { $or: ownerFields.map((field) => ({ [field]: req.user._id })) };
  return { _id: null };
};

router.get('/', requirePermission('dashboard', 'view'), asyncHandler(async (req, res) => {
  const scopeOf = (moduleKey, action, fallback = 'none') => getScope(req.permissions, moduleKey, action) || fallback;
  const employeeScope = scopeOf('employees', 'view');
  const teamScope = scopeOf('teams', 'view');
  const clientScope = scopeOf('clients', 'view');
  const jobScope = scopeOf('jobs', 'view');
  const candidateScope = scopeOf('candidates', 'view');
  const applicationScope = scopeOf('applications', 'view');
  const interviewScope = scopeOf('interviews', 'view');
  const leaveScope = scopeOf('leaves', 'view');
  const supportScope = scopeOf('support', 'view');
  const followUpScope = scopeOf('followups', 'view');
  const productivityScope = scopeOf('productivity', 'view');
  const reviewsScope = scopeOf('reviews', 'view');

  const today = parseDateOnly(formatDateOnly(new Date()));
  const now = new Date();
  const nextWeek = addDays(now, 7);

  const employeeFilter = employeeScope === 'all'
    ? { isActive: true }
    : employeeScope === 'team'
      ? { isActive: true, team: { $in: req.teamIds || [] } }
      : { isActive: true, _id: req.user._id };

  const interviewFilter = interviewScope === 'all'
    ? {}
    : interviewScope === 'team'
      ? { team: { $in: req.teamIds || [] } }
      : interviewScope === 'own'
        ? { $or: [{ createdBy: req.user._id }, { interviewers: req.user._id }] }
        : { _id: null };

  const applicationFilter = scopedQuery(req, applicationScope, ['assignedTo', 'createdBy', 'recruiter']);

  const reviewStatusFilter = reviewsScope === 'own'
    ? { employee: req.user._id, status: { $in: ['submitted', 'under_review'] } }
    : reviewsScope !== 'none'
      ? { ...scopedQuery(req, reviewsScope, ['employee']), status: { $in: ['submitted', 'under_review'] } }
      : null;

  const [
    employeeCount, teamCount, clientCount, openJobs, candidateCount, applicationCount,
    interviewsUpcoming, pendingLeaves, openTickets, pendingFollowUps, pendingReviews,
    myAttendance, stageCounts, recentApplications, upcomingInterviews,
  ] = await Promise.all([
    employeeScope === 'none' ? 0 : User.countDocuments(employeeFilter),
    teamScope === 'none'
      ? 0
      : teamScope === 'all'
        ? Team.countDocuments({})
        : req.teamIds ? req.teamIds.length : 0,
    clientScope === 'none' ? 0 : Client.countDocuments(scopedQuery(req, clientScope, ['owner', 'createdBy'])),
    jobScope === 'none' ? 0 : Job.countDocuments({ status: 'open', ...scopedQuery(req, jobScope, ['recruiter', 'createdBy']) }),
    candidateScope === 'none' ? 0 : Candidate.countDocuments(scopedQuery(req, candidateScope, ['owner', 'createdBy'])),
    applicationScope === 'none' ? 0 : Application.countDocuments(applicationFilter),
    interviewScope === 'none'
      ? 0
      : Interview.countDocuments({ ...interviewFilter, status: 'scheduled', scheduledAt: { $gte: now, $lte: nextWeek } }),
    leaveScope === 'none' ? 0 : Leave.countDocuments({ ...scopedQuery(req, leaveScope, ['employee']), status: 'pending' }),
    supportScope === 'none' ? 0 : SupportTicket.countDocuments({ ...scopedQuery(req, supportScope, ['requester', 'createdBy', 'assignedTo']), status: { $in: ['open', 'in_progress'] } }),
    followUpScope === 'none' ? 0 : FollowUp.countDocuments({ ...scopedQuery(req, followUpScope, ['owner', 'createdBy']), status: 'pending', dueDate: { $lte: nextWeek } }),
    reviewStatusFilter ? DailyWork.countDocuments(reviewStatusFilter) : 0,
    Attendance.findOne({ employee: req.user._id, workDate: today }).lean(),
    applicationScope === 'none'
      ? []
      : Application.aggregate([{ $match: applicationFilter }, { $group: { _id: '$stage', count: { $sum: 1 } } }]),
    applicationScope === 'none'
      ? []
      : Application.find(applicationFilter)
        .populate('candidate', 'firstName lastName')
        .populate('job', 'title')
        .sort('-appliedAt').limit(5).lean(),
    interviewScope === 'none'
      ? []
      : Interview.find({ ...interviewFilter, status: 'scheduled', scheduledAt: { $gte: now } })
        .populate('candidate', 'firstName lastName')
        .populate('job', 'title')
        .sort('scheduledAt').limit(5).lean(),
  ]);

  let productivity = null;
  if (productivityScope !== 'none') {
    const prodReq = { user: req.user, teamIds: req.teamIds, permScope: productivityScope };
    productivity = await buildProductivityOverview({
      req: prodReq,
      from: addDays(today, -29),
      to: today,
      groupBy: 'daily',
      date: today,
      period: 'monthly',
    });
  }

  const myDailyWork = await DailyWork.findOne({ employee: req.user._id, workDate: today }).lean();

  res.json({
    role: req.user.role,
    date: formatDateOnly(today),
    cards: {
      employees: employeeScope === 'none' ? null : employeeCount,
      teams: teamScope === 'none' ? null : teamCount,
      clients: clientScope === 'none' ? null : clientCount,
      openJobs: jobScope === 'none' ? null : openJobs,
      candidates: candidateScope === 'none' ? null : candidateCount,
      applications: applicationScope === 'none' ? null : applicationCount,
      interviewsThisWeek: interviewScope === 'none' ? null : interviewsUpcoming,
      pendingLeaves: leaveScope === 'none' ? null : pendingLeaves,
      openTickets: supportScope === 'none' ? null : openTickets,
      dueFollowUps: followUpScope === 'none' ? null : pendingFollowUps,
      pendingReviews: reviewStatusFilter ? pendingReviews : null,
      approvedThisMonth: productivity ? productivity.totals.approvedTotal : null,
    },
    productivity: productivity
      ? {
        totals: productivity.totals,
        statusCounts: productivity.statusCounts,
        timeseries: productivity.timeseries,
        employees: productivity.employees.slice(0, 10),
        teams: productivity.teams,
        targetAttainment: productivity.targetAttainment.slice(0, 8),
        pending: productivity.pending,
        activeEmployees: productivity.activeEmployees,
      }
      : null,
    pipeline: stageCounts.reduce((acc, row) => { acc[row._id] = row.count; return acc; }, {}),
    attendanceToday: myAttendance,
    dailyWorkToday: myDailyWork,
    recentApplications,
    upcomingInterviews,
  });
}));

module.exports = router;
