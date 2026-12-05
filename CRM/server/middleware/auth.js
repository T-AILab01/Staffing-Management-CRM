const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { User } = require('../models/User');
const { Team } = require('../models/Team');
const { unauthorized, forbidden } = require('../utils/errors');

const signToken = (user) => jwt.sign(
  { sub: String(user._id) },
  config.jwtSecret,
  { expiresIn: config.jwtExpiresIn, issuer: 'staffing-crm' },
);

const verifyToken = (token) => jwt.verify(token, config.jwtSecret, { issuer: 'staffing-crm' });

const resolveTeamIds = async (user) => {
  if (!user.team) {
    const led = await Team.find({ leader: user._id }).select('_id').lean();
    return led.map((team) => team._id);
  }
  const ids = [user.team];
  if (user.role === 'team_leader') {
    const led = await Team.find({ leader: user._id }).select('_id').lean();
    led.forEach((team) => {
      if (String(team._id) !== String(user.team)) ids.push(team._id);
    });
  }
  return ids;
};

const authenticate = async (req, res, next) => {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (!token) throw unauthorized();

    let payload;
    try {
      payload = verifyToken(token);
    } catch (err) {
      throw unauthorized('Session expired or invalid. Please sign in again.');
    }

    const user = await User.findById(payload.sub).select('-passwordHash');
    if (!user || !user.isActive) throw unauthorized('Account is inactive or no longer exists');

    req.user = user;
    req.teamIds = await resolveTeamIds(user);
    next();
  } catch (err) {
    next(err);
  }
};

const requireRoles = (...roles) => (req, res, next) => {
  if (!req.user) return next(unauthorized());
  if (!roles.includes(req.user.role)) return next(forbidden('Your role cannot access this resource'));
  return next();
};

module.exports = { signToken, verifyToken, authenticate, requireRoles, resolveTeamIds };
