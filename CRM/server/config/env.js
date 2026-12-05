require('dotenv').config();

const path = require('path');

const bool = (value, fallback) => {
  if (value === undefined) return fallback;
  return String(value).toLowerCase() === 'true';
};

const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/staffing_crm',
  jwtSecret: process.env.JWT_SECRET || 'insecure-development-secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || 'uploads'),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB || 8) * 1024 * 1024,
  seedAdminEmail: process.env.SEED_ADMIN_EMAIL || 'admin@staffingcrm.local',
  seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || 'Admin@12345',
  trustProxy: bool(process.env.TRUST_PROXY, false),
  demoMode: bool(process.env.DEMO_MODE, true),
};

config.isProduction = config.env === 'production';
config.evidenceDir = path.join(config.uploadDir, 'evidence');
config.resumeDir = path.join(config.uploadDir, 'resumes');

if (config.isProduction && config.jwtSecret === 'insecure-development-secret') {
  throw new Error('JWT_SECRET must be configured in production');
}

module.exports = config;
