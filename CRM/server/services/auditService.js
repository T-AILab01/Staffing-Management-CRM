const { AuditLog } = require('../models/AuditLog');

const audit = async (req, { action, module, entityId, description, meta } = {}) => {
  try {
    await AuditLog.create({
      actor: req.user ? req.user._id : null,
      actorName: req.user ? req.user.name : 'System',
      actorRole: req.user ? req.user.role : 'system',
      action,
      module,
      entityId: entityId ? String(entityId) : undefined,
      description,
      ip: req.ip,
      method: req.method,
      path: req.originalUrl,
      meta,
    });
  } catch (err) {
    // Auditing must never break the business operation.
    console.error('Audit log failed:', err.message);
  }
};

module.exports = { audit };
