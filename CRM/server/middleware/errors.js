const { HttpError } = require('../utils/errors');
const multer = require('multer');

const notFoundHandler = (req, res) => {
  res.status(404).json({ error: 'Resource not found' });
};

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }

  if (err instanceof multer.MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE'
      ? 'The uploaded file exceeds the size limit'
      : `Upload failed: ${err.message}`;
    return res.status(400).json({ error: message });
  }

  if (err.name === 'ValidationError') {
    const details = Object.values(err.errors).map((e) => e.message);
    return res.status(400).json({ error: 'Validation failed', details });
  }

  if (err.name === 'CastError') {
    return res.status(400).json({ error: `Invalid value for ${err.path}` });
  }

  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || { field: 1 }).join(', ');
    const friendly = {
      email: 'An account or candidate with this email already exists',
      'employee+workDate': 'A daily work entry already exists for this employee and date',
      code: 'This code is already in use',
    }[field];
    return res.status(409).json({ error: friendly || `Duplicate value for ${field}` });
  }

  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }

  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }

  if (process.env.NODE_ENV !== 'test') {
    console.error(err);
  }
  return res.status(500).json({ error: 'Something went wrong. Please try again.' });
};

module.exports = { notFoundHandler, errorHandler };
