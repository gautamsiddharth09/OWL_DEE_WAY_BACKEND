const mongoose = require('mongoose');

const heroSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'homepage', unique: true },
    images: {
      type: [{ type: String, required: true }],
      validate: {
        validator: (images) => images.length >= 3 && images.length <= 4,
        message: 'Homepage hero must contain 3 or 4 images',
      },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('HeroSettings', heroSettingsSchema);
