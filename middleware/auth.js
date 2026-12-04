const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const env = require('../config/env');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const getDecodedUserId = (decoded) => {
  if (!decoded || typeof decoded.id !== 'string') return null;
  if (!mongoose.isObjectIdOrHexString(decoded.id)) return null;
  return decoded.id;
};

const normalizeAccountRole = async (user) => {
  if (['seller', 'delivery'].includes(user.role)) {
    user.role = 'customer';
    await user.save();
  }
  if (!['customer', 'admin'].includes(user.role)) {
    throw new ApiError(403, 'Only user and admin accounts are available');
  }
  return user;
};

const auth = asyncHandler(async (req, res, next) => {
  const token = req.cookies?.[env.authCookieName];

  if (!token) {
    throw new ApiError(401, 'Please log in to continue');
  }

  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !env.clientOrigins.includes(req.get('origin'))) {
    throw new ApiError(403, 'Request origin is not allowed');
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

  let user = await User.findById(userId).select('-passwordHash');
  if (!user || !user.isActive || (decoded.sessionVersion || 0) !== (user.sessionVersion || 0)) {
    throw new ApiError(401, 'Account is not available');
  }

  user = await normalizeAccountRole(user);
  req.user = user;
  next();
});

const optionalAuth = asyncHandler(async (req, res, next) => {
  const token = req.cookies?.[env.authCookieName];
  if (!token) return next();

  let decoded;
  try {
    decoded = jwt.verify(token, env.jwtSecret);
  } catch {
    return next();
  }

  const userId = getDecodedUserId(decoded);
  if (!userId) return next();

  let user = await User.findById(userId).select('-passwordHash');
  if (user && user.isActive && (decoded.sessionVersion || 0) === (user.sessionVersion || 0)) {
    user = await normalizeAccountRole(user);
    req.user = user;
  }

  next();
});

const requireTrustedOrigin = (req, res, next) => {
  if (!env.clientOrigins.includes(req.get('origin'))) {
    throw new ApiError(403, 'Request origin is not allowed');
  }
  next();
};

module.exports = { auth, optionalAuth, requireTrustedOrigin };
