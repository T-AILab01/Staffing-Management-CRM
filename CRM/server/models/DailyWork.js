const mongoose = require('mongoose');
const { DAILY_WORK_STATUSES } = require('../config/constants');

const evidenceSchema = new mongoose.Schema({
  kind: { type: String, enum: ['file', 'note', 'url'], default: 'file' },
  originalName: String,
  storedName: String,
  mimeType: String,
  size: Number,
  note: { type: String, trim: true, maxlength: 2000 },
  url: { type: String, trim: true, maxlength: 500 },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  uploadedAt: { type: Date, default: Date.now },
  reviewerComment: { type: String, maxlength: 1000 },
}, { _id: true });

const historySchema = new mongoose.Schema({
  at: { type: Date, default: Date.now },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: String,
  action: String,
  fromStatus: String,
  toStatus: String,
  comment: String,
}, { _id: false });

const dailyWorkSchema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  workDate: { type: Date, required: true, index: true },
  companyApplications: { type: Number, required: true, min: 0, max: 100000, default: 0 },
  easyApplyApplications: { type: Number, required: true, min: 0, max: 100000, default: 0 },
  totalApplications: { type: Number, min: 0, default: 0, index: true },
  notes: { type: String, trim: true, maxlength: 4000 },
  status: { type: String, enum: DAILY_WORK_STATUSES, default: 'draft', index: true },
  submittedAt: { type: Date },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: { type: Date },
  reviewComment: { type: String, trim: true, maxlength: 2000 },
  rejectionReason: { type: String, trim: true, maxlength: 2000 },
  correctionReason: { type: String, trim: true, maxlength: 2000 },
  evidence: [evidenceSchema],
  history: [historySchema],
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', index: true },
}, { timestamps: true });

dailyWorkSchema.index({ employee: 1, workDate: 1 }, { unique: true });
dailyWorkSchema.index({ status: 1, workDate: -1 });

dailyWorkSchema.pre('validate', function computeTotal(next) {
  this.totalApplications = Number(this.companyApplications || 0) + Number(this.easyApplyApplications || 0);
  next();
});

const DailyWork = mongoose.model('DailyWork', dailyWorkSchema);

module.exports = { DailyWork };
