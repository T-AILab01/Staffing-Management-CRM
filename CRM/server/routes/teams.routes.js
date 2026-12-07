const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { Team } = require('../models/Team');
const { User } = require('../models/User');
const { requirePermission } = require('../middleware/permissions');
const { assertRecordScope } = require('../middleware/scope');
const { parsePagination, paginationMeta, sanitizeSort, escapeRegex } = require('../utils/helpers');
const { badRequest, notFound, conflict, forbidden } = require('../utils/errors');
const { audit } = require('../services/auditService');

const router = express.Router();

const canAccessTeam = (req, team) => {
  if (req.permScope === 'all') return true;
  if (req.permScope === 'team' || req.permScope === 'own') {
    return (req.teamIds || []).some((id) => String(id) === String(team._id));
  }
  return false;
};

router.get('/', requirePermission('teams', 'view'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  if (req.permScope !== 'all') filter._id = { $in: req.teamIds || [] };
  if (req.query.status) filter.status = String(req.query.status);
  if (req.query.q) {
    const rx = new RegExp(escapeRegex(String(req.query.q).slice(0, 80)), 'i');
    filter.$or = [{ name: rx }, { code: rx }, { department: rx }];
  }
  const sort = sanitizeSort(req.query.sort, ['name', 'code', 'createdAt'], 'name');
  const [items, total, counts] = await Promise.all([
    Team.find(filter).populate('leader', 'name email role').sort(sort).skip(skip).limit(limit).lean(),
    Team.countDocuments(filter),
    User.aggregate([
      { $match: { isActive: true, team: { $ne: null } } },
      { $group: { _id: '$team', count: { $sum: 1 } } },
    ]),
  ]);
  const countMap = counts.reduce((acc, row) => { acc[String(row._id)] = row.count; return acc; }, {});
  res.json({
    items: items.map((team) => ({ ...team, memberCount: countMap[String(team._id)] || 0 })),
    pagination: paginationMeta({ page, limit, total }),
  });
}));

router.get('/options', asyncHandler(async (req, res) => {
  const filter = req.user.role === 'admin' || req.user.role === 'hr' ? {} : { _id: { $in: req.teamIds || [] } };
  const teams = await Team.find(filter).select('name code').sort('name').lean();
  res.json({ items: teams });
}));

router.get('/:id', requirePermission('teams', 'view'), asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id).populate('leader', 'name email role phone').lean();
  if (!team) throw notFound('Team not found');
  if (!canAccessTeam(req, team)) throw forbidden('This team is outside your scope');
  const members = await User.find({ team: team._id, isActive: true })
    .select('name email role designation phone').sort('name').lean();
  res.json({ item: { ...team, members } });
}));

router.post('/', requirePermission('teams', 'create'), asyncHandler(async (req, res) => {
  const { name, code, leader, department, description, status = 'active' } = req.body;
  if (!name || !code) throw badRequest('Team name and code are required');
  const existing = await Team.findOne({ code: String(code).toUpperCase().trim() }).lean();
  if (existing) throw conflict('A team with this code already exists');

  if (leader) {
    const leaderUser = await User.findById(leader).select('role').lean();
    if (!leaderUser) throw badRequest('Selected leader does not exist');
    if (leaderUser.role !== 'team_leader') throw badRequest('Team leader must have the Team Leader role');
  }

  const team = await Team.create({
    name: String(name).trim(),
    code: String(code).toUpperCase().trim(),
    leader: leader || null,
    department,
    description,
    status,
    createdBy: req.user._id,
  });
  await audit(req, { action: 'create', module: 'teams', entityId: team._id, description: `Created team ${team.name}` });
  res.status(201).json({ item: team });
}));

router.put('/:id', requirePermission('teams', 'edit'), asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) throw notFound('Team not found');
  if (!canAccessTeam(req, team)) throw forbidden('This team is outside your scope');

  if (req.body.name !== undefined) team.name = String(req.body.name).trim();
  if (req.body.department !== undefined) team.department = req.body.department;
  if (req.body.description !== undefined) team.description = req.body.description;
  if (req.body.status !== undefined) {
    if (!['active', 'inactive'].includes(req.body.status)) throw badRequest('Invalid team status');
    team.status = req.body.status;
  }
  if (req.body.leader !== undefined) {
    if (req.user.role === 'team_leader' && String(team.leader) === String(req.user._id)) {
      if (req.body.leader !== null && String(req.body.leader) !== String(req.user._id)) {
        throw forbidden('A Team Leader cannot reassign their own team leadership');
      }
    }
    if (req.body.leader) {
      const leaderUser = await User.findById(req.body.leader).select('role').lean();
      if (!leaderUser) throw badRequest('Selected leader does not exist');
      if (leaderUser.role !== 'team_leader') throw badRequest('Team leader must have the Team Leader role');
    }
    team.leader = req.body.leader || null;
  }
  if (req.body.code !== undefined && String(req.body.code).toUpperCase() !== team.code) {
    if (req.permScope !== 'all') throw forbidden('Only Admin or HR can change the team code');
    const clash = await Team.findOne({ code: String(req.body.code).toUpperCase().trim(), _id: { $ne: team._id } }).lean();
    if (clash) throw conflict('Another team already uses this code');
    team.code = String(req.body.code).toUpperCase().trim();
  }

  await team.save();
  await audit(req, { action: 'update', module: 'teams', entityId: team._id, description: `Updated team ${team.name}` });
  res.json({ item: team });
}));

router.delete('/:id', requirePermission('teams', 'delete'), asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) throw notFound('Team not found');
  if (!canAccessTeam(req, team)) throw forbidden('This team is outside your scope');
  const members = await User.countDocuments({ team: team._id, isActive: true });
  if (members > 0) throw badRequest('Move active team members before deleting this team');
  await team.deleteOne();
  await audit(req, { action: 'delete', module: 'teams', entityId: team._id, description: `Deleted team ${team.name}` });
  res.json({ ok: true });
}));

module.exports = router;
