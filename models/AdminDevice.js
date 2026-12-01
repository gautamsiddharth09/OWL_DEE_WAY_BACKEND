const mongoose = require('mongoose');

const adminDeviceSchema = new mongoose.Schema(
  {
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    fcmToken: { type: String, required: true, unique: true },
    deviceType: { type: String, enum: ['android_chrome', 'web'], default: 'web' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('AdminDevice', adminDeviceSchema);
