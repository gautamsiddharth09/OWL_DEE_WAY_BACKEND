const webpush = require('web-push');
const env = require('../config/env');
const PushSubscription = require('../models/PushSubscription');

const sendWebPush = async (userId, notification) => {
  const { publicKey, privateKey, subject } = env.webPush;
  if (!publicKey || !privateKey) return;

  webpush.setVapidDetails(subject, publicKey, privateKey);
  const subscriptions = await PushSubscription.find({ user: userId });
  const payload = JSON.stringify({
    title: notification.title,
    body: notification.body,
    data: notification.data || {},
  });

  await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await webpush.sendNotification(subscription.toObject(), payload);
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        await subscription.deleteOne();
        return;
      }
      console.error(`Web Push delivery failed (${error.statusCode || 'unknown'}): ${error.message}`);
    }
  }));
};

module.exports = { sendWebPush };
