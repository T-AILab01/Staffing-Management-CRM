const mongoose = require('mongoose');

const resumeSchema = new mongoose.Schema({
  originalName: String,
  storedName: String,
  mimeType: String,
  size: Number,
  uploadedAt: { type: Date, default: Date.now },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { _id: false });

const candidateSchema = new mongoose.Schema({
  firstName: { type: String, required: true, trim: true, maxlength: 80 },
  lastName: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 190 },
  phone: { type: String, trim: true, maxlength: 40 },
  location: { type: String, trim: true, maxlength: 160 },
  currentCompany: { type: String, trim: true, maxlength: 160 },
  experienceYears: { type: Number, min: 0, max: 60, default: 0 },
  skills: [{ type: String, trim: true }],
  source: {
    type: String,
    enum: ['referral', 'linkedin', 'job_board', 'company_website', 'agency', 'walk_in', 'other'],
    default: 'other',
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'placed', 'blacklisted'],
    default: 'active',
    index: true,
  },
  notes: { type: String, trim: true, maxlength: 4000 },
  resume: resumeSchema,
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', index: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

candidateSchema.virtual('fullName').get(function fullName() {
  return `${this.firstName} ${this.lastName}`.trim();
});

candidateSchema.set('toJSON', { virtuals: true });
candidateSchema.set('toObject', { virtuals: true });
candidateSchema.index({ firstName: 'text', lastName: 'text', email: 'text', skills: 'text' });

const Candidate = mongoose.model('Candidate', candidateSchema);

module.exports = { Candidate };
