const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 200 },
  message: { type: String, trim: true, maxlength: 1000 },
  type: { type: String, enum: ['info', 'success', 'warning', 'error'], default: 'info' },
  link: { type: String, trim: true, maxlength: 300 },
  readAt: { type: Date, default: null, index: true },
}, { timestamps: true });

notificationSchema.index({ user: 1, createdAt: -1 });

const Notification = mongoose.model('Notification', notificationSchema);

module.exports = { Notification };
