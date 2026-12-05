const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { Interview } = require('../models/Interview');
const { Leave } = require('../models/Leave');
const { FollowUp } = require('../models/FollowUp');
const { Job } = require('../models/Job');
const { Team } = require('../models/Team');
const { requireAnyPermission } = require('../middleware/permissions');
const { parseDateOnly, formatDateOnly, startOfMonth, endOfMonth, addDays } = require('../utils/dates');
const { badRequest } = require('../utils/errors');

const router = express.Router();

router.get('/', requireAnyPermission([['calendar', 'view']]), asyncHandler(async (req, res) => {
  const today = parseDateOnly(formatDateOnly(new Date()));
  const from = parseDateOnly(req.query.from) || startOfMonth(today);
  const to = parseDateOnly(req.query.to) || endOfMonth(today);
  if (!from || !to) throw badRequest('Invalid calendar date range');
  if (to < from) throw badRequest('End date must be after start date');
  if (to - from > 120 * 86400000) throw badRequest('Calendar range cannot exceed 120 days');

  const scope = req.permScope;
  const teamIds = req.teamIds || [];

  const interviewFilter = {
    scheduledAt: { $gte: from, $lte: addDays(to, 1) },
    status: { $ne: 'cancelled' },
  };
  if (scope === 'team') interviewFilter.team = { $in: teamIds };
  if (scope === 'own') interviewFilter.$or = [{ createdBy: req.user._id }, { interviewers: req.user._id }];

  const leaveFilter = {
    status: { $in: ['pending', 'approved'] },
    fromDate: { $lte: to },
    toDate: { $gte: from },
  };
  if (scope === 'team') leaveFilter.team = { $in: teamIds };
  if (scope === 'own') leaveFilter.employee = req.user._id;

  const followUpFilter = { dueDate: { $gte: from, $lte: addDays(to, 1) }, status: 'pending' };
  if (scope === 'team') followUpFilter.team = { $in: teamIds };
  if (scope === 'own') followUpFilter.$or = [{ owner: req.user._id }, { createdBy: req.user._id }];

  const jobFilter = { closingDate: { $gte: from, $lte: addDays(to, 1) }, status: 'open' };
  if (scope === 'team') jobFilter.team = { $in: teamIds };
  if (scope === 'own') jobFilter.recruiter = req.user._id;

  const [interviews, leaves, followUps, jobs, teams] = await Promise.all([
    Interview.find(interviewFilter)
      .populate('candidate', 'firstName lastName')
      .populate('job', 'title').populate('interviewers', 'name').lean(),
    Leave.find(leaveFilter).populate('employee', 'name').lean(),
    FollowUp.find(followUpFilter).populate('owner', 'name').lean(),
    Job.find(jobFilter).populate('client', 'name').lean(),
    Team.find({ _id: { $in: teamIds } }).select('name code').lean(),
  ]);

  const teamMap = teams.reduce((acc, team) => { acc[String(team._id)] = team.name; return acc; }, {});

  const events = [
    ...interviews.map((item) => ({
      id: `interview-${item._id}`,
      type: 'interview',
      title: `Interview: ${item.candidate ? `${item.candidate.firstName} ${item.candidate.lastName}` : 'Candidate'}`,
      subtitle: item.job ? item.job.title : item.round,
      start: item.scheduledAt,
      end: new Date(new Date(item.scheduledAt).getTime() + (item.durationMinutes || 45) * 60000),
      status: item.status,
      link: '#!/interviews',
      meta: {
        mode: item.mode,
        round: item.round,
        interviewers: (item.interviewers || []).map((i) => i.name),
      },
    })),
    ...leaves.map((item) => ({
      id: `leave-${item._id}`,
      type: 'leave',
      title: `Leave: ${item.employee ? item.employee.name : 'Employee'}`,
      subtitle: `${item.type} leave (${item.days} day${item.days === 1 ? '' : 's'})`,
      start: item.fromDate,
      end: addDays(item.toDate, 1),
      allDay: true,
      status: item.status,
      link: '#!/leaves',
      meta: { team: teamMap[String(item.team)] },
    })),
    ...followUps.map((item) => ({
      id: `followup-${item._id}`,
      type: 'followup',
      title: `Follow-up: ${item.leadName}`,
      subtitle: item.company || item.channel,
      start: item.dueDate,
      allDay: true,
      status: item.priority,
      link: '#!/followups',
      meta: { owner: item.owner ? item.owner.name : null },
    })),
    ...jobs.map((item) => ({
      id: `job-${item._id}`,
      type: 'job',
      title: `Job closing: ${item.title}`,
      subtitle: item.client ? item.client.name : '',
      start: item.closingDate,
      allDay: true,
      status: 'open',
      link: '#!/jobs',
      meta: {},
    })),
  ].sort((a, b) => new Date(a.start) - new Date(b.start));

  res.json({ from: formatDateOnly(from), to: formatDateOnly(to), events });
}));

module.exports = router;
