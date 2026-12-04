const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    recipientRole: { type: String, enum: ['admin', 'user'], required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', select: false },
    title: { type: String, required: true },
    message: String,
    body: String,
    type: { type: String, default: 'order' },
    relatedOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
    data: mongoose.Schema.Types.Mixed,
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true }
);

notificationSchema.index({ recipientId: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, isRead: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
