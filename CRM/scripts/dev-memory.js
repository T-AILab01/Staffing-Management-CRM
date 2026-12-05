/* Local verification helper: boots the CRM against an in-memory MongoDB.
   Use `npm start` (with MongoDB running) or MongoDB Atlas for normal operation. */
process.env.NODE_ENV = process.env.NODE_ENV || 'development';
process.env.DEMO_MODE = process.env.DEMO_MODE || 'true';

const { MongoMemoryServer } = require('mongodb-memory-server');

(async () => {
  const memoryServer = await MongoMemoryServer.create({
    binary: { version: process.env.MEMORY_MONGO_VERSION || '7.0.14' },
  });
  process.env.MONGODB_URI = memoryServer.getUri('staffing_crm');
  console.log('In-memory MongoDB started. Data is discarded when this process stops.');
  console.log('For a persistent database, install MongoDB and run `npm start`.');

  require('../server/server');

  const stop = async () => {
    await memoryServer.stop().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
})().catch((err) => {
  console.error('Could not start in-memory MongoDB:', err.message);
  console.error('Install MongoDB Community Server or set MONGODB_URI to Atlas, then run `npm start`.');
  process.exit(1);
});
