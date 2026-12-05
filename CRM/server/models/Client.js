const mongoose = require('mongoose');

const clientSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 160 },
  company: { type: String, trim: true, maxlength: 160 },
  email: { type: String, trim: true, lowercase: true, maxlength: 190 },
  phone: { type: String, trim: true, maxlength: 40 },
  industry: { type: String, trim: true, maxlength: 120 },
  location: { type: String, trim: true, maxlength: 160 },
  website: { type: String, trim: true, maxlength: 200 },
  status: { type: String, enum: ['active', 'inactive'], default: 'active', index: true },
  notes: { type: String, trim: true, maxlength: 2000 },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', index: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

clientSchema.index({ name: 'text', company: 'text', industry: 'text', email: 'text' });

const Client = mongoose.model('Client', clientSchema);

module.exports = { Client };
