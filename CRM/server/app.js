const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const morgan = require('morgan');
const path = require('path');

const config = require('./config/env');
const { authenticate } = require('./middleware/auth');
const { notFoundHandler, errorHandler } = require('./middleware/errors');

const app = express();

app.set('trust proxy', config.trustProxy);
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));
app.use(compression());
if (process.env.CORS_ORIGIN) {
  app.use(cors({ origin: process.env.CORS_ORIGIN.split(','), credentials: true }));
}
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
if (config.env !== 'test') {
  app.use(morgan(config.env === 'production' ? 'combined' : 'dev'));
}

app.get('/api/health', (req, res) => {
  const mongoose = require('mongoose');
  res.json({
    status: 'ok',
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    time: new Date().toISOString(),
  });
});

app.use('/api/auth', require('./routes/auth.routes'));

app.use('/api', authenticate);

app.use('/api/employees', require('./routes/employees.routes'));
app.use('/api/permissions', require('./routes/permissions.routes'));
app.use('/api/profile', require('./routes/profile.routes'));
app.use('/api/teams', require('./routes/teams.routes'));
app.use('/api/clients', require('./routes/clients.routes'));
app.use('/api/jobs', require('./routes/jobs.routes'));
app.use('/api/candidates', require('./routes/candidates.routes'));
app.use('/api/applications', require('./routes/applications.routes'));
app.use('/api/interviews', require('./routes/interviews.routes'));
app.use('/api/feedback', require('./routes/feedback.routes'));
app.use('/api/attendance', require('./routes/attendance.routes'));
app.use('/api/leaves', require('./routes/leaves.routes'));
app.use('/api/marketing', require('./routes/marketing.routes'));
app.use('/api/followups', require('./routes/followups.routes'));
app.use('/api/support', require('./routes/support.routes'));
app.use('/api/notifications', require('./routes/notifications.routes'));
app.use('/api/calendar', require('./routes/calendar.routes'));
app.use('/api/audit', require('./routes/audit.routes'));
app.use('/api/dashboard', require('./routes/dashboard.routes'));
app.use('/api/settings', require('./routes/settings.routes'));
app.use('/api/daily-work', require('./routes/dailyWork.routes'));
app.use('/api/targets', require('./routes/targets.routes'));
app.use('/api/reviews', require('./routes/reviews.routes'));
app.use('/api/productivity', require('./routes/productivity.routes'));
app.use('/api/reports', require('./routes/reports.routes'));
app.use('/api/import-export', require('./routes/importExport.routes'));

app.use('/api', notFoundHandler);

const publicDir = path.join(__dirname, '..', 'public');
app.use(express.static(publicDir, { index: false, maxAge: config.isProduction ? '7d' : 0 }));

app.get('*', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.use(errorHandler);

module.exports = app;
