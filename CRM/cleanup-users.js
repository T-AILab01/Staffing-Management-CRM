require('dotenv').config();
const mongoose = require('mongoose');
const fs = require('fs');

const keepEmails = [
  'admin@staffingcrm.local',
  'hr1794143592213@crm.com',
  'tl1794143592213@crm.com',
  'tl1794143655342@crm.com',
  'emp1794143592213@crm.com',
  'mu1794143592213@crm.com',
  'emp1794143655342@crm.com',
  'mu1794143655342@crm.com'
];

(async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI);

    const collection = mongoose.connection.collection('users');
    const users = await collection.find({}).toArray();

    console.log('Current users:', users.length);

    if (users.length !== 52) {
      throw new Error('Expected 52 users. No deletion performed.');
    }

    const keep = users.filter(u => keepEmails.includes(u.email));
    const remove = users.filter(u => !keepEmails.includes(u.email));

    if (keep.length !== 8 || remove.length !== 44) {
      throw new Error('User selection mismatch. No deletion performed.');
    }

    const backupFile = 'users-backup-before-cleanup.json';
    fs.writeFileSync(backupFile, JSON.stringify(users, null, 2));

    console.log('Backup created:', backupFile);
    console.log('Users to keep:', keep.length);
    console.log('Users to delete:', remove.length);

    const result = await collection.deleteMany({
      email: { $nin: keepEmails }
    });

    console.log('Deleted users:', result.deletedCount);
    console.log('Remaining users:', await collection.countDocuments());

  } catch (error) {
    console.error('ERROR:', error.message);
  } finally {
    await mongoose.disconnect();
  }
})();
