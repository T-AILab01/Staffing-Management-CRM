const { User } = require('../models/User');

const userSummary = (user) => {
  if (!user) return null;
  const id = user._id || user;
  return { _id: id, name: user.name, email: user.email, role: user.role };
};

const serializeUser = (user) => {
  if (!user) return null;
  return {
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    designation: user.designation,
    phone: user.phone,
    employeeCode: user.employeeCode,
    team: user.team,
    isActive: user.isActive,
    joinedAt: user.joinedAt,
    lastLoginAt: user.lastLoginAt,
    settings: user.settings,
    createdAt: user.createdAt,
  };
};

const createNotification = async ({ user, title, message, type = 'info', link }) => {
  if (!user) return null;
  return require('../models/Notification').Notification.create({ user, title, message, type, link });
};

const notifyMany = async (userIds, payload) => {
  const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
  if (!ids.length) return;
  await require('../models/Notification').Notification.insertMany(
    ids.map((user) => ({ user, ...payload })),
  );
};

const teamLeaderIds = async (teamId) => {
  if (!teamId) return [];
  const { Team } = require('../models/Team');
  const leaders = await Team.find({ _id: teamId }).select('leader').lean();
  return leaders.map((t) => t.leader).filter(Boolean);
};

const adminIds = async () => {
  const admins = await User.find({ role: 'admin', isActive: true }).select('_id').lean();
  return admins.map((a) => a._id);
};

module.exports = { userSummary, serializeUser, createNotification, notifyMany, teamLeaderIds, adminIds };
