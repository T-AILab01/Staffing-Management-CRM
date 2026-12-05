const config = require('./config/env');
const { connect, disconnect } = require('./config/db');
const { ensureUploadDirs } = require('./middleware/upload');
const { ensureRoleDefaults } = require('./services/permissionService');
const app = require('./app');

const start = async () => {
  ensureUploadDirs();
  await connect(config.mongoUri);
  await ensureRoleDefaults();

  const { autoSeedIfEmpty } = require('./seed');
  if (config.demoMode) await autoSeedIfEmpty();

  const server = app.listen(config.port, () => {
    console.log(`Staffing CRM running at http://localhost:${config.port} (${config.env})`);
    console.log(`MongoDB: ${config.mongoUri.replace(/\/\/[^@]+@/, '//***@')}`);
    console.log(`Uploads: ${config.uploadDir}`);
  });

  const shutdown = async (signal) => {
    console.log(`\n${signal} received, shutting down...`);
    server.close(async () => {
      await disconnect();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

start().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
