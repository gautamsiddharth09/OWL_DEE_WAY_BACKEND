const HeroSettings = require('../models/HeroSettings');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/response');
const DEFAULT_HERO_IMAGES = require('../utils/heroImages');
const { uploadHeroImage } = require('../services/cloudinaryService');

const getHeroImages = asyncHandler(async (req, res) => {
  const settings = await HeroSettings.findOne({ key: 'homepage' }).select('images');
  success(res, { images: settings?.images?.length ? settings.images : DEFAULT_HERO_IMAGES });
});

const uploadImages = asyncHandler(async (req, res) => {
  if (!req.files?.length) throw new ApiError(400, 'Choose at least one hero image');
  if (req.files.length > 4) throw new ApiError(400, 'Upload no more than 4 hero images at a time');
  const images = await Promise.all(req.files.map(uploadHeroImage));
  success(res, { images }, 'Hero images uploaded', 201);
});

const saveHeroImages = asyncHandler(async (req, res) => {
  const { images } = req.body;
  if (!Array.isArray(images) || images.length < 3 || images.length > 4) {
    throw new ApiError(400, 'Select between 3 and 4 hero images');
  }
  for (const image of images) {
    if (typeof image !== 'string' || image.length > 1000) {
      throw new ApiError(400, 'Each hero image must be a valid HTTPS URL');
    }
    let url;
    try {
      url = new URL(image);
    } catch {
      throw new ApiError(400, 'Each hero image must be a valid HTTPS URL');
    }
    if (url.protocol !== 'https:') throw new ApiError(400, 'Each hero image must be a valid HTTPS URL');
  }

  const settings = await HeroSettings.findOneAndUpdate(
    { key: 'homepage' },
    { $set: { images } },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  );
  success(res, { images: settings.images }, 'Homepage hero updated');
});

module.exports = { getHeroImages, uploadImages, saveHeroImages };
