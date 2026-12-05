const mongoose = require('mongoose');
const { ROLES } = require('../config/constants');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 190 },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: Object.values(ROLES), required: true, default: ROLES.EMPLOYEE, index: true },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', default: null, index: true },
  designation: { type: String, trim: true, maxlength: 120 },
  phone: { type: String, trim: true, maxlength: 40 },
  employeeCode: { type: String, trim: true, maxlength: 40, sparse: true, unique: true },
  joinedAt: { type: Date, default: Date.now },
  isActive: { type: Boolean, default: true, index: true },
  lastLoginAt: { type: Date },
  settings: {
    theme: { type: String, enum: ['light', 'dark'], default: 'light' },
    emailNotifications: { type: Boolean, default: true },
    dashboardDensity: { type: String, enum: ['comfortable', 'compact'], default: 'comfortable' },
  },
  permissionsUpdatedAt: { type: Date, default: Date.now },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

userSchema.index({ name: 'text', email: 'text', employeeCode: 'text' });

userSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    _id: this._id,
    name: this.name,
    email: this.email,
    role: this.role,
    team: this.team,
    designation: this.designation,
    phone: this.phone,
    employeeCode: this.employeeCode,
    joinedAt: this.joinedAt,
    isActive: this.isActive,
    lastLoginAt: this.lastLoginAt,
    settings: this.settings,
    createdAt: this.createdAt,
  };
};

const User = mongoose.model('User', userSchema);

module.exports = { User };
