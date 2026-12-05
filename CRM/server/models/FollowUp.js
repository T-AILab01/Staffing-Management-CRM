const mongoose = require('mongoose');

const followUpSchema = new mongoose.Schema({
  leadName: { type: String, required: true, trim: true, maxlength: 160 },
  company: { type: String, trim: true, maxlength: 160 },
  contactEmail: { type: String, trim: true, lowercase: true, maxlength: 190 },
  contactPhone: { type: String, trim: true, maxlength: 40 },
  dueDate: { type: Date, required: true, index: true },
  status: {
    type: String,
    enum: ['pending', 'completed', 'cancelled'],
    default: 'pending',
    index: true,
  },
  priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
  channel: {
    type: String,
    enum: ['call', 'email', 'whatsapp', 'linkedin', 'meeting', 'other'],
    default: 'call',
  },
  notes: { type: String, trim: true, maxlength: 3000 },
  completedAt: { type: Date },
  outcome: { type: String, trim: true, maxlength: 1000 },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

followUpSchema.index({ leadName: 'text', company: 'text', contactEmail: 'text' });

const FollowUp = mongoose.model('FollowUp', followUpSchema);

module.exports = { FollowUp };
