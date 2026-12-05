const mongoose = require('mongoose');
const { TARGET_PERIODS } = require('../config/constants');

const targetSchema = new mongoose.Schema({
  scope: { type: String, enum: ['employee', 'team'], required: true, index: true },
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', index: true },
  period: { type: String, enum: TARGET_PERIODS, required: true, index: true },
  effectiveFrom: { type: Date, required: true, index: true },
  effectiveTo: { type: Date, default: null },
  companyTarget: { type: Number, required: true, min: 0, max: 1000000 },
  easyApplyTarget: { type: Number, required: true, min: 0, max: 1000000 },
  totalTarget: { type: Number, min: 0, default: 0 },
  notes: { type: String, trim: true, maxlength: 2000 },
  isActive: { type: Boolean, default: true, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

targetSchema.pre('validate', function computeTotal(next) {
  this.totalTarget = Number(this.companyTarget || 0) + Number(this.easyApplyTarget || 0);
  next();
});

targetSchema.index({ scope: 1, employee: 1, team: 1, period: 1, effectiveFrom: -1 });

const WorkTarget = mongoose.model('WorkTarget', targetSchema);

module.exports = { WorkTarget };
