const mongoose = require('mongoose');

const auditSchema = new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  actorName: String,
  actorRole: String,
  action: { type: String, required: true, index: true },
  module: { type: String, required: true, index: true },
  entityId: { type: String },
  description: { type: String, maxlength: 1000 },
  ip: String,
  method: String,
  path: String,
  meta: { type: mongoose.Schema.Types.Mixed },
}, { timestamps: true });

auditSchema.index({ createdAt: -1 });
auditSchema.index({ module: 1, action: 1, createdAt: -1 });

const AuditLog = mongoose.model('AuditLog', auditSchema);

module.exports = { AuditLog };
