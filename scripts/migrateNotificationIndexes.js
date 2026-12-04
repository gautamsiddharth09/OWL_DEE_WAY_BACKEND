const mongoose = require('mongoose');
const env = require('../config/env');
const Notification = require('../models/Notification');
const User = require('../models/User');

mongoose.set('autoIndex', false);

const migrate = async () => {
  await mongoose.connect(env.mongoUri);
  const notifications = await Notification.collection.find(
    {},
    { projection: { recipientId: 1, recipientRole: 1, user: 1, message: 1, body: 1, relatedOrderId: 1, data: 1 } }
  ).toArray();
  const ids = [...new Set(notifications.map((item) => item.recipientId || item.user).filter(Boolean).map(String))];
  const users = await User.collection.find(
    { _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) } },
    { projection: { role: 1 } }
  ).toArray();
  const roleById = new Map(users.map((user) => [String(user._id), user.role === 'admin' ? 'admin' : 'user']));
  const operations = notifications.flatMap((item) => {
    const recipientId = item.recipientId || item.user;
    if (!recipientId) return [];
    const set = {
      recipientId,
      recipientRole: item.recipientRole || roleById.get(String(recipientId)) || 'user',
    };
    if (!item.message && item.body) set.message = item.body;
    if (!item.relatedOrderId && item.data?.orderId) set.relatedOrderId = item.data.orderId;
    const update = { $set: set };
    if (item.user) update.$unset = { user: '' };
    return [{ updateOne: { filter: { _id: item._id }, update } }];
  });
  if (operations.length) await Notification.collection.bulkWrite(operations);

  await Notification.collection.createIndex(
    { recipientId: 1, createdAt: -1 },
    { name: 'recipientId_1_createdAt_-1' }
  );
  await Notification.collection.createIndex(
    { recipientId: 1, isRead: 1, createdAt: -1 },
    { name: 'recipientId_1_isRead_1_createdAt_-1' }
  );
  console.log(`Notification indexes ready. Migrated ${operations.length} notification record(s).`);
};

migrate()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => {});
  });
