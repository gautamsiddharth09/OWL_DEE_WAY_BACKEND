const env = require('../config/env');

const errorHandler = (err, req, res, next) => {
  const statusCode = err.code === 11000 ? 409 : err.statusCode || 500;
  const message = err.code === 11000
    ? 'An account already uses this email or phone number'
    : err.message || 'Internal server error';

  if (env.nodeEnv !== 'production') {
    console.error(err);
  }

  res.status(statusCode).json({
    success: false,
    message,
    details: err.details || undefined,
  });
};

module.exports = errorHandler;
