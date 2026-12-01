const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const env = require('../config/env');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const getBearerToken = (header) => {
  if (typeof header !== 'string') return null;

  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
};

const getDecodedUserId = (decoded) => {
  if (!decoded || typeof decoded.id !== 'string') return null;
  if (!mongoose.isObjectIdOrHexString(decoded.id)) return null;
  return decoded.id;
};

const auth = asyncHandler(async (req, res, next) => {
  const token = getBearerToken(req.headers.authorization);

  if (!token) {
    throw new ApiError(401, 'Please log in to continue');
  }

  let decoded;
  try {
    decoded = jwt.verify(token, env.jwtSecret);
  } catch {
    throw new ApiError(401, 'Session expired. Please log in again');
  }

  const userId = getDecodedUserId(decoded);
  if (!userId) {
    throw new ApiError(401, 'Session expired. Please log in again');
  }

  const user = await User.findById(userId).select('-passwordHash');
  if (!user || !user.isActive) {
    throw new ApiError(401, 'Account is not available');
  }

  req.user = user;
  next();
});

const optionalAuth = asyncHandler(async (req, res, next) => {
  const token = getBearerToken(req.headers.authorization);
  if (!token) return next();

  let decoded;
  try {
    decoded = jwt.verify(token, env.jwtSecret);
  } catch {
    return next();
  }

  const userId = getDecodedUserId(decoded);
  if (!userId) return next();

  const user = await User.findById(userId).select('-passwordHash');
  if (user && user.isActive) req.user = user;

  next();
});

module.exports = { auth, optionalAuth };
