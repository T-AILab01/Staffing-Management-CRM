const mongoose = require('mongoose');

const marketingSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 160 },
  channel: {
    type: String,
    enum: ['linkedin', 'facebook', 'instagram', 'whatsapp', 'email', 'event', 'other'],
    default: 'linkedin',
  },
  type: {
    type: String,
    enum: ['campaign', 'post', 'lead_generation', 'outreach', 'event', 'other'],
    default: 'campaign',
  },
  status: {
    type: String,
    enum: ['planned', 'active', 'completed', 'cancelled'],
    default: 'planned',
    index: true,
  },
  startDate: { type: Date },
  endDate: { type: Date },
  budget: { type: Number, min: 0, default: 0 },
  leadsGenerated: { type: Number, min: 0, default: 0 },
  description: { type: String, trim: true, maxlength: 3000 },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

marketingSchema.index({ title: 'text', description: 'text' });

const MarketingActivity = mongoose.model('MarketingActivity', marketingSchema);

module.exports = { MarketingActivity };
