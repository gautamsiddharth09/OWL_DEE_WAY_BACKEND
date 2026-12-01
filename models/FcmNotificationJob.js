const mongoose = require('mongoose');

const fcmNotificationJobSchema = new mongoose.Schema(
  {
    dedupeKey: { type: String, required: true, unique: true },
    adminIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }],
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    deliveredDeviceIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'AdminDevice' }],
    status: { type: String, enum: ['pending', 'processing', 'sent', 'failed'], default: 'pending', index: true },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now, index: true },
    lockedAt: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    lastError: { type: String, default: null },
  },
  { timestamps: true }
);

fcmNotificationJobSchema.index({ status: 1, nextAttemptAt: 1, createdAt: 1 });

module.exports = mongoose.model('FcmNotificationJob', fcmNotificationJobSchema);
