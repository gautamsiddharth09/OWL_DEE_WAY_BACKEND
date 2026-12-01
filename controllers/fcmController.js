const AdminDevice = require('../models/AdminDevice');
const { isFirebaseConfigured } = require('../services/firebaseAdminService');
const { success } = require('../utils/response');

const registerDevice = async (req, res) => {
  const { fcmToken, deviceType } = req.body;
  await AdminDevice.findOneAndUpdate(
    { fcmToken },
    { $set: { adminId: req.user._id, deviceType } },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  );
  success(res, { registered: true }, 'Notification device registered');
};

const removeDevice = async (req, res) => {
  await AdminDevice.deleteOne({ adminId: req.user._id, fcmToken: req.body.fcmToken });
  success(res, { removed: true }, 'Notification device removed');
};

const getStatus = async (req, res) => {
  const deviceCount = await AdminDevice.countDocuments({ adminId: req.user._id });
  success(res, { configured: isFirebaseConfigured(), deviceCount });
};

module.exports = { registerDevice, removeDevice, getStatus };
