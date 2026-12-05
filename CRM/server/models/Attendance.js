const mongoose = require('mongoose');

const attendanceSchema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  workDate: { type: Date, required: true, index: true },
  checkIn: { type: Date },
  checkOut: { type: Date },
  status: {
    type: String,
    enum: ['present', 'absent', 'half_day', 'leave', 'wfh', 'late'],
    default: 'present',
    index: true,
  },
  workedMinutes: { type: Number, min: 0, default: 0 },
  notes: { type: String, trim: true, maxlength: 1000 },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

attendanceSchema.index({ employee: 1, workDate: 1 }, { unique: true });

attendanceSchema.pre('save', function computeMinutes(next) {
  if (this.checkIn && this.checkOut) {
    this.workedMinutes = Math.max(0, Math.round((this.checkOut - this.checkIn) / 60000));
  }
  next();
});

const Attendance = mongoose.model('Attendance', attendanceSchema);

module.exports = { Attendance };
