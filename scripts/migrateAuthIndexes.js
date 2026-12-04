const mongoose = require('mongoose');
const env = require('../config/env');

mongoose.set('autoIndex', false);
const User = require('../models/User');
const Otp = require('../models/Otp');

const migrate = async () => {
  await mongoose.connect(env.mongoUri);
  const users = await User.collection.find(
    {},
    { projection: { email: 1, phone: 1, mobileNumber: 1, customerId: 1 } }
  ).toArray();
  const valuesByField = {
    email: new Map(),
    phone: new Map(),
    mobileNumber: new Map(),
    customerId: new Map(),
  };

  users.forEach((user) => {
    Object.keys(valuesByField).forEach((field) => {
      const value = typeof user[field] === 'string'
        ? (field === 'email' ? user[field].trim().toLowerCase() : user[field].trim())
        : '';
      if (value) valuesByField[field].set(value, (valuesByField[field].get(value) || 0) + 1);
    });
  });
  for (const [field, values] of Object.entries(valuesByField)) {
    const duplicates = [...values.values()].filter((count) => count > 1).length;
    if (duplicates) {
      throw new Error(`Authentication index migration stopped: ${duplicates} duplicate normalized ${field} group(s) need manual resolution`);
    }
  }

  const operations = users.flatMap((user) => {
    const set = {};
    const unset = {};
    Object.keys(valuesByField).forEach((field) => {
      const value = typeof user[field] === 'string'
        ? (field === 'email' ? user[field].trim().toLowerCase() : user[field].trim())
        : '';
      if (value && value !== user[field]) set[field] = value;
      if (!value && user[field] != null) unset[field] = '';
    });
    const update = {};
    if (Object.keys(set).length) update.$set = set;
    if (Object.keys(unset).length) update.$unset = unset;
    if (!Object.keys(update).length) return [];
    return [{ updateOne: { filter: { _id: user._id }, update } }];
  });
  if (operations.length) await User.collection.bulkWrite(operations);

  const indexes = await User.collection.indexes();
  for (const field of ['phone', 'mobileNumber', 'customerId', 'email', 'googleId']) {
    const fieldIndexes = indexes.filter((index) => (
      Object.keys(index.key).length === 1 && index.key[field] === 1
    ));
    for (const index of fieldIndexes) {
      if (!index.unique || !index.sparse || index.name !== `${field}_1`) {
        await User.collection.dropIndex(index.name);
      }
    }
    await User.collection.createIndex(
      { [field]: 1 },
      { unique: true, sparse: true, name: `${field}_1` }
    );
  }
  await Otp.collection.createIndex({ email: 1 }, { unique: true, name: 'email_1' });
  await Otp.collection.createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0, name: 'purgeAt_1' });

  console.log(`Authentication indexes ready. Normalized ${operations.length} user record(s).`);
};

migrate()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => {});
  });
