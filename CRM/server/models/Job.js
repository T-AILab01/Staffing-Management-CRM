const mongoose = require('mongoose');

const jobSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 160 },
  client: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', index: true },
  description: { type: String, trim: true, maxlength: 10000 },
  location: { type: String, trim: true, maxlength: 160 },
  employmentType: {
    type: String,
    enum: ['full_time', 'part_time', 'contract', 'internship', 'remote'],
    default: 'full_time',
  },
  salaryMin: { type: Number, min: 0 },
  salaryMax: { type: Number, min: 0 },
  currency: { type: String, default: 'USD', maxlength: 8 },
  positions: { type: Number, min: 1, default: 1 },
  skills: [{ type: String, trim: true }],
  status: { type: String, enum: ['open', 'on_hold', 'closed'], default: 'open', index: true },
  postedDate: { type: Date, default: Date.now },
  closingDate: { type: Date },
  recruiter: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

jobSchema.index({ title: 'text', description: 'text', location: 'text' });

const Job = mongoose.model('Job', jobSchema);

module.exports = { Job };
