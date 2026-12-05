require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { User } = require('./server/models/User');

(async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI);

    const email = 'admin@staffingcrm.local';
    const existing = await User.findOne({ email });

    if (existing) {
      console.log('This email already exists. No changes made.');
      return;
    }

    const password = 'Admin@12345';
    const passwordHash = await bcrypt.hash(password, 12);

    await User.create({
      name: 'System Administrator',
      email,
      passwordHash,
      role: 'admin',
      designation: 'System Administrator',
      employeeCode: 'ADMIN-001',
      isActive: true
    });

    console.log('Admin account created successfully.');
    console.log('Email: admin@staffingcrm.local');
    console.log('Password: Admin@12345');
  } catch (error) {
    console.error(error.message);
  } finally {
    await mongoose.disconnect();
  }
})();
