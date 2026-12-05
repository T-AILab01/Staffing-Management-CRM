const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config/env');
const { badRequest } = require('../utils/errors');

const safeOriginalName = (name) => String(name || 'file')
  .replace(/[\u0000-\u001f\u007f]/g, '')
  .replace(/[\\/]/g, '_')
  .slice(-180) || 'file';

const ensureUploadDirs = () => {
  [config.uploadDir, config.evidenceDir, config.resumeDir].forEach((dir) => {
    fs.mkdirSync(dir, { recursive: true });
  });
};

const makeUploader = ({ destination, allowedMimeTypes, fieldName, maxFiles = 1 }) => {
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      fs.mkdirSync(destination, { recursive: true });
      cb(null, destination);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '').slice(0, 10);
      cb(null, `${Date.now()}-${crypto.randomBytes(16).toString('hex')}${ext}`);
    },
  });

  const uploader = multer({
    storage,
    limits: { fileSize: config.maxUploadBytes, files: maxFiles },
    fileFilter: (req, file, cb) => {
      if (!allowedMimeTypes.includes(file.mimetype)) {
        return cb(badRequest(`Unsupported file type: ${file.mimetype}`));
      }
      return cb(null, true);
    },
  });

  return (req, res, next) => {
    const handler = fieldName ? uploader.single(fieldName) : uploader.any();
    handler(req, res, (err) => {
      if (err) return next(err);
      return next();
    });
  };
};

const evidenceUpload = makeUploader({
  destination: config.evidenceDir,
  allowedMimeTypes: require('../config/constants').EVIDENCE_MIME_TYPES,
  fieldName: 'evidence',
});

const resumeUpload = makeUploader({
  destination: config.resumeDir,
  allowedMimeTypes: require('../config/constants').RESUME_MIME_TYPES,
  fieldName: 'resume',
});

const resolveStoredFile = (dir, storedName) => {
  const base = path.basename(String(storedName || ''));
  if (!base || base !== storedName) return null;
  const fullPath = path.resolve(dir, base);
  if (!fullPath.startsWith(path.resolve(dir) + path.sep)) return null;
  if (!fs.existsSync(fullPath)) return null;
  return fullPath;
};

const removeStoredFile = (dir, storedName) => {
  const fullPath = resolveStoredFile(dir, storedName);
  if (!fullPath) return;
  fs.promises.unlink(fullPath).catch(() => {});
};

const fileMeta = (file) => ({
  originalName: safeOriginalName(file.originalname),
  storedName: file.filename,
  mimeType: file.mimetype,
  size: file.size,
});

module.exports = {
  ensureUploadDirs,
  evidenceUpload,
  resumeUpload,
  resolveStoredFile,
  removeStoredFile,
  safeOriginalName,
  fileMeta,
};
