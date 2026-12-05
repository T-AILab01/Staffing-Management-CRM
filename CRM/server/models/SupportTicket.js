const mongoose = require('mongoose');

const supportSchema = new mongoose.Schema({
  ticketNumber: { type: String, unique: true, index: true },
  subject: { type: String, required: true, trim: true, maxlength: 200 },
  description: { type: String, required: true, trim: true, maxlength: 5000 },
  category: {
    type: String,
    enum: ['access', 'hardware', 'software', 'network', 'recruitment_tool', 'other'],
    default: 'other',
  },
  priority: { type: String, enum: ['low', 'medium', 'high', 'urgent'], default: 'medium', index: true },
  status: {
    type: String,
    enum: ['open', 'in_progress', 'resolved', 'closed'],
    default: 'open',
    index: true,
  },
  requester: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', index: true },
  resolution: { type: String, trim: true, maxlength: 3000 },
  resolvedAt: { type: Date },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

supportSchema.pre('save', function assignNumber(next) {
  if (!this.ticketNumber) {
    const stamp = Date.now().toString(36).toUpperCase();
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    this.ticketNumber = `TKT-${stamp}-${rand}`;
  }
  next();
});

supportSchema.index({ subject: 'text', description: 'text' });

const SupportTicket = mongoose.model('SupportTicket', supportSchema);

module.exports = { SupportTicket };
