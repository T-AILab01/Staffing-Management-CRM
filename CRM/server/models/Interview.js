const mongoose = require('mongoose');

const interviewSchema = new mongoose.Schema({
  candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'Candidate', required: true, index: true },
  application: { type: mongoose.Schema.Types.ObjectId, ref: 'Application', index: true },
  job: { type: mongoose.Schema.Types.ObjectId, ref: 'Job', index: true },
  round: { type: String, default: 'Round 1', maxlength: 80 },
  interviewers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  scheduledAt: { type: Date, required: true, index: true },
  durationMinutes: { type: Number, min: 5, max: 480, default: 45 },
  mode: { type: String, enum: ['video', 'phone', 'onsite'], default: 'video' },
  location: { type: String, trim: true, maxlength: 300 },
  status: {
    type: String,
    enum: ['scheduled', 'completed', 'cancelled', 'no_show'],
    default: 'scheduled',
    index: true,
  },
  notes: { type: String, trim: true, maxlength: 4000 },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

interviewSchema.index({ scheduledAt: 1, status: 1 });

const Interview = mongoose.model('Interview', interviewSchema);

module.exports = { Interview };
