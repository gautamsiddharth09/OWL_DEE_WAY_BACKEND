const cloudinary = require('cloudinary').v2;
const env = require('../config/env');
const ApiError = require('../utils/ApiError');

const uploadImage = (file, folder) => {
  const { cloudName, apiKey, apiSecret } = env.cloudinary;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new ApiError(503, 'Cloudinary is not configured. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET to backend/.env.');
  }

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder, resource_type: 'image' },
      (error, result) => {
        if (error) {
          reject(new ApiError(502, `Cloudinary image upload failed: ${error.message}`));
          return;
        }
        resolve(result.secure_url);
      }
    );
    stream.end(file.buffer);
  });
};

const uploadProductImage = (file) => uploadImage(file, 'owl-dee-way/products');
const uploadHeroImage = (file) => uploadImage(file, 'owl-dee-way/home-hero');
const uploadReviewImage = (file) => uploadImage(file, 'owl-dee-way/reviews');

module.exports = { uploadProductImage, uploadHeroImage, uploadReviewImage };
