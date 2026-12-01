const PushSubscription = require('../models/PushSubscription');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/response');
const env = require('../config/env');

const getPublicKey = asyncHandler(async (_req, res) => {
  if (!env.webPush.publicKey || !env.webPush.privateKey) {
    throw new ApiError(503, 'Admin push notifications are not configured on the server');
  }
  success(res, { publicKey: env.webPush.publicKey });
});

const saveSubscription = asyncHandler(async (req, res) => {
  const { endpoint, keys, expirationTime } = req.body;
  if (
    typeof endpoint !== 'string' ||
    !endpoint.startsWith('https://') ||
    typeof keys?.p256dh !== 'string' ||
    !keys.p256dh ||
    typeof keys?.auth !== 'string' ||
    !keys.auth
  ) {
    throw new ApiError(400, 'A valid browser push subscription is required');
  }

  const subscription = await PushSubscription.findOneAndUpdate(
    { endpoint },
    {
      user: req.user._id,
      endpoint,
      keys: { p256dh: keys.p256dh, auth: keys.auth },
      expirationTime: Number.isFinite(expirationTime) ? expirationTime : null,
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  );
  success(res, { id: subscription._id }, 'Push notifications enabled', 201);
});

const deleteSubscription = asyncHandler(async (req, res) => {
  const { endpoint } = req.body;
  if (typeof endpoint !== 'string') throw new ApiError(400, 'Subscription endpoint is required');
  await PushSubscription.deleteOne({ user: req.user._id, endpoint });
  success(res, {}, 'Push notifications disabled');
});

module.exports = { getPublicKey, saveSubscription, deleteSubscription };
