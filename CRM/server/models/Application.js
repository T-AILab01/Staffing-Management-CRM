const mongoose = require('mongoose');

const applicationSchema = new mongoose.Schema({
  candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'Candidate', required: true, index: true },
  job: { type: mongoose.Schema.Types.ObjectId, ref: 'Job', required: true, index: true },
  stage: {
    type: String,
    enum: ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn'],
    default: 'applied',
    index: true,
  },
  source: { type: String, enum: ['company', 'easy_apply', 'referral', 'agency', 'other'], default: 'company' },
  appliedAt: { type: Date, default: Date.now, index: true },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  recruiter: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', index: true },
  expectedSalary: { type: Number, min: 0 },
  notes: { type: String, trim: true, maxlength: 4000 },
  statusHistory: [{
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    from: String,
    to: String,
    note: String,
  }],
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

applicationSchema.index({ candidate: 1, job: 1 }, { unique: true });
applicationSchema.index({ stage: 1, appliedAt: -1 });

const Application = mongoose.model('Application', applicationSchema);

module.exports = { Application };
