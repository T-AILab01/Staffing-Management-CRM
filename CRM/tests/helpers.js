const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const start = async () => {
  const mongo = await MongoMemoryServer.create();
  const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'staffing-crm-test-'));

  process.env.NODE_ENV = 'test';
  process.env.DEMO_MODE = 'false';
  process.env.JWT_SECRET = 'test-only-secret';
  process.env.UPLOAD_DIR = uploadDir;
  process.env.MONGODB_URI = mongo.getUri();

  // Everything below must be required after the environment is set because
  // config/env.js snapshots process.env at module load.
  const { connect, disconnect } = require('../server/config/db');
  const { ensureRoleDefaults } = require('../server/services/permissionService');
  const { ensureUploadDirs } = require('../server/middleware/upload');
  const { seedDemoData } = require('../server/seed');
  const { signToken } = require('../server/middleware/auth');
  const { User } = require('../server/models/User');
  const { Team } = require('../server/models/Team');
  const app = require('../server/app');

  await connect(mongo.getUri());
  ensureUploadDirs();
  await ensureRoleDefaults();
  await seedDemoData({ quiet: true });

  const users = await User.find({}).lean();
  const teams = await Team.find({}).lean();
  const byEmail = Object.fromEntries(users.map((user) => [user.email, user]));
  const teamByCode = Object.fromEntries(teams.map((team) => [team.code, team]));

  const specFor = {
    admin: 'admin@staffingcrm.local',
    hr: 'hr@staffingcrm.local',
    lead: 'lead@staffingcrm.local',
    lead2: 'lead2@staffingcrm.local',
    employee: 'employee@staffingcrm.local',
    vikram: 'vikram@staffingcrm.local',
    sneha: 'sneha@staffingcrm.local',
    arjun: 'arjun@staffingcrm.local',
  };

  const tokens = new Map();
  const tokenFor = (who) => {
    if (!tokens.has(who)) {
      const user = byEmail[specFor[who]];
      if (!user) throw new Error(`Unknown test user: ${who}`);
      tokens.set(who, signToken(user));
    }
    return tokens.get(who);
  };

  const as = (who) => {
    const bearer = `Bearer ${tokenFor(who)}`;
    return {
      get: (url) => request(app).get(url).set('Authorization', bearer),
      post: (url) => request(app).post(url).set('Authorization', bearer),
      put: (url) => request(app).put(url).set('Authorization', bearer),
      delete: (url) => request(app).delete(url).set('Authorization', bearer),
    };
  };

  const close = async () => {
    await disconnect();
    await mongo.stop();
    fs.rmSync(uploadDir, { recursive: true, force: true });
  };

  return {
    app,
    request,
    close,
    as,
    tokenFor,
    userFor: (who) => byEmail[specFor[who]],
    teamByCode,
    users,
    teams,
  };
};

module.exports = { start };
