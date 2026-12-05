const mongoose = require('mongoose');

const connect = async (uri, options = {}) => {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: 20,
    ...options,
  });
  return mongoose.connection;
};

const disconnect = async () => {
  await mongoose.disconnect();
};

module.exports = { connect, disconnect, mongoose };
