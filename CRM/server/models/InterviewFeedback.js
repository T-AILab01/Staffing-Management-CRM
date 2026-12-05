const mongoose = require('mongoose');

const feedbackSchema = new mongoose.Schema({
  interview: { type: mongoose.Schema.Types.ObjectId, ref: 'Interview', required: true, index: true },
  candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'Candidate', index: true },
  interviewer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  rating: { type: Number, min: 1, max: 5, required: true },
  technicalScore: { type: Number, min: 1, max: 5 },
  communicationScore: { type: Number, min: 1, max: 5 },
  recommendation: {
    type: String,
    enum: ['strong_hire', 'hire', 'hold', 'reject', 'strong_reject'],
    required: true,
  },
  strengths: { type: String, trim: true, maxlength: 2000 },
  weaknesses: { type: String, trim: true, maxlength: 2000 },
  comments: { type: String, trim: true, maxlength: 4000 },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

feedbackSchema.index({ interview: 1, interviewer: 1 }, { unique: true });

const InterviewFeedback = mongoose.model('InterviewFeedback', feedbackSchema);

module.exports = { InterviewFeedback };
