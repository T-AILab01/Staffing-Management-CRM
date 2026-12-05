const mongoose = require('mongoose');

const leaveSchema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: {
    type: String,
    enum: ['casual', 'sick', 'earned', 'unpaid', 'maternity', 'other'],
    default: 'casual',
  },
  fromDate: { type: Date, required: true, index: true },
  toDate: { type: Date, required: true },
  days: { type: Number, min: 0.5 },
  reason: { type: String, required: true, trim: true, maxlength: 2000 },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'cancelled'],
    default: 'pending',
    index: true,
  },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  decidedAt: { type: Date },
  decisionNote: { type: String, trim: true, maxlength: 1000 },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

leaveSchema.index({ status: 1, fromDate: 1 });

const Leave = mongoose.model('Leave', leaveSchema);

module.exports = { Leave };
