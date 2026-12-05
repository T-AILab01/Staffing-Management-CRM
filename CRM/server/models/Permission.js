const mongoose = require('mongoose');

const grantsSchema = new mongoose.Schema({}, { strict: false, _id: false });

const rolePermissionSchema = new mongoose.Schema({
  role: { type: String, required: true, unique: true, index: true },
  grants: { type: grantsSchema, default: {} },
  version: { type: Number, default: 1 },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

const RolePermission = mongoose.model('RolePermission', rolePermissionSchema);

const userPermissionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  grants: { type: grantsSchema, default: {} },
  version: { type: Number, default: 1 },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

const UserPermission = mongoose.model('UserPermission', userPermissionSchema);

const permissionAuditSchema = new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  actorName: String,
  targetType: { type: String, enum: ['role', 'user'], required: true },
  targetId: { type: String, required: true, index: true },
  targetLabel: String,
  changes: [{
    module: String,
    action: String,
    from: String,
    to: String,
  }],
  note: { type: String, maxlength: 500 },
}, { timestamps: true });

permissionAuditSchema.index({ createdAt: -1 });

const PermissionAudit = mongoose.model('PermissionAudit', permissionAuditSchema);

module.exports = { RolePermission, UserPermission, PermissionAudit };
