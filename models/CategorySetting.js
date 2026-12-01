const mongoose = require('mongoose');

const categorySettingSchema = new mongoose.Schema({
  key: { type: String, unique: true, required: true },
  name: String,
  commissionPercent: { type: Number, default: 8 },
});

module.exports = mongoose.model('CategorySetting', categorySettingSchema);
