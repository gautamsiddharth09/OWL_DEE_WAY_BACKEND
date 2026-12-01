const multer = require('multer');
const ApiError = require('../utils/ApiError');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
  fileFilter: (req, file, callback) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      callback(new ApiError(400, 'Only JPG, PNG, and WebP images are supported'));
      return;
    }
    callback(null, true);
  },
});

const uploadProductImages = (req, res, next) => {
  upload.array('images', 5)(req, res, (error) => {
    if (error instanceof multer.MulterError) {
      const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      next(new ApiError(status, error.code === 'LIMIT_FILE_SIZE'
        ? 'Each image must be 5 MB or smaller'
        : 'Upload up to 5 images at a time'));
      return;
    }
    if (error) {
      next(error);
      return;
    }
    next();
  });
};

module.exports = uploadProductImages;
