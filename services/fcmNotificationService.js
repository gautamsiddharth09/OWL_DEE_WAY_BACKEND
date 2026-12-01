const AdminDevice = require('../models/AdminDevice');
const FcmNotificationJob = require('../models/FcmNotificationJob');
const { getFirebaseMessaging, isFirebaseConfigured } = require('./firebaseAdminService');

const MAX_ATTEMPTS = 8;
const MAX_JOBS_PER_PASS = 20;
const LOCK_TIMEOUT_MS = 2 * 60 * 1000;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;

let workerTimer;
let processing = false;

const enqueueAdminNotification = async ({ dedupeKey, adminIds, data }) => {
  if (!isFirebaseConfigured() || adminIds.length === 0) return new Set();
  const devices = await AdminDevice.find({ adminId: { $in: adminIds } }).select('adminId').lean();
  if (devices.length === 0) return new Set();

  const registeredAdminIds = [...new Set(devices.map((device) => String(device.adminId)))];
  await FcmNotificationJob.updateOne(
    { dedupeKey },
    {
      $setOnInsert: {
        dedupeKey,
        adminIds: registeredAdminIds,
        data,
        status: 'pending',
        nextAttemptAt: new Date(),
      },
    },
    { upsert: true }
  );
  scheduleProcessing();
  return new Set(registeredAdminIds);
};

const isInvalidFidError = (error) =>
  ['messaging/registration-token-not-registered', 'messaging/invalid-recipient', 'messaging/invalid-argument'].includes(
    error.code || error.errorInfo?.code
  );

const claimNextJob = async () => {
  const now = new Date();
  return FcmNotificationJob.findOneAndUpdate(
    {
      $or: [
        { status: 'pending', nextAttemptAt: { $lte: now } },
        { status: 'processing', lockedAt: { $lte: new Date(now.getTime() - LOCK_TIMEOUT_MS) } },
      ],
    },
    { $set: { status: 'processing', lockedAt: now }, $inc: { attempts: 1 } },
    { new: true, sort: { createdAt: 1 } }
  );
};

const deliverJob = async (job) => {
  const messaging = getFirebaseMessaging();
  if (!messaging) throw new Error('Firebase Admin credentials are not configured');

  const devices = await AdminDevice.find({ adminId: { $in: job.adminIds } }).select('_id fcmToken').lean();
  const deliveredIds = new Set(job.deliveredDeviceIds.map(String));
  const jobData = Object.fromEntries(Object.entries(job.data || {}).map(([key, value]) => [key, String(value)]));
  let retryableError;

  for (const device of devices) {
    if (deliveredIds.has(String(device._id))) continue;
    try {
      await messaging.send({
        fid: device.fcmToken,
        data: jobData,
        webpush: {
          headers: { TTL: '86400', Urgency: 'high' },
        },
      });
      await FcmNotificationJob.updateOne({ _id: job._id }, { $addToSet: { deliveredDeviceIds: device._id } });
    } catch (error) {
      if (isInvalidFidError(error)) {
        await AdminDevice.deleteOne({ _id: device._id });
        continue;
      }
      retryableError = error;
      break;
    }
  }

  if (retryableError) throw retryableError;
  await FcmNotificationJob.updateOne(
    { _id: job._id },
    { $set: { status: 'sent', sentAt: new Date(), lockedAt: null, lastError: null } }
  );
};

const processJobs = async () => {
  if (processing) return;
  processing = true;
  try {
    for (let count = 0; count < MAX_JOBS_PER_PASS; count += 1) {
      const job = await claimNextJob();
      if (!job) break;
      try {
        await deliverJob(job);
      } catch (error) {
        const delay = Math.min(5000 * (2 ** Math.max(job.attempts - 1, 0)), MAX_RETRY_DELAY_MS);
        const permanentlyFailed = job.attempts >= MAX_ATTEMPTS;
        await FcmNotificationJob.updateOne(
          { _id: job._id },
          {
            $set: {
              status: permanentlyFailed ? 'failed' : 'pending',
              nextAttemptAt: new Date(Date.now() + delay),
              lockedAt: null,
              lastError: String(error.code || error.message || 'FCM delivery failed').slice(0, 500),
            },
          }
        );
        console.error(`FCM notification delivery failed (${job.dedupeKey}): ${error.code || error.message}`);
      }
    }
  } finally {
    processing = false;
  }
};

const scheduleProcessing = () => {
  setImmediate(() => {
    processJobs().catch((error) => console.error(`FCM queue processing failed: ${error.message}`));
  });
};

const startFcmNotificationWorker = () => {
  if (workerTimer || !isFirebaseConfigured()) return;
  workerTimer = setInterval(scheduleProcessing, 10000);
  workerTimer.unref?.();
  scheduleProcessing();
};

module.exports = { enqueueAdminNotification, startFcmNotificationWorker };
