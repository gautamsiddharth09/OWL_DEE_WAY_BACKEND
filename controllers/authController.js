const Otp = require('../models/Otp');
const User = require('../models/User');
const Shop = require('../models/Shop');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/response');

const sendOtp = asyncHandler(async (req, res) => {
  const { phone } = req.body;
  const existingUser = await User.findOne({ phone }).select('role');
  if (existingUser?.role === 'admin') {
    throw new ApiError(400, 'Admins must sign in with their password');
  }
  const code = env.nodeEnv === 'production' ? String(Math.floor(100000 + Math.random() * 900000)) : env.otpStatic;

  await Otp.deleteMany({ phone });
  await Otp.create({
    phone,
    code,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
  });

  // In development the static OTP is returned so testers can log in without SMS
  success(res, {
    phone,
    expiresIn: 300,
    demoOtp: env.nodeEnv === 'production' ? undefined : code,
  }, 'OTP sent successfully');
});

const verifyOtp = asyncHandler(async (req, res) => {
  const { phone, code, name } = req.body;
  const otp = await Otp.findOne({ phone }).sort({ createdAt: -1 });

  if (!otp || otp.expiresAt < new Date()) {
    throw new ApiError(400, 'OTP expired. Please request a new one');
  }

  if (otp.code !== code) {
    otp.attempts += 1;
    await otp.save();
    throw new ApiError(400, 'Invalid OTP');
  }

  let user = await User.findOne({ phone });
  if (user?.role === 'admin') {
    throw new ApiError(400, 'Admins must sign in with their password');
  }
  if (!user) {
    user = await User.create({
      phone,
      name: name || 'Customer',
      role: 'customer',
    });
  } else if (['seller', 'delivery'].includes(user.role)) {
    user.role = 'customer';
    await user.save();
  } else if (user.role !== 'customer') {
    throw new ApiError(403, 'Only user and admin accounts are available');
  }

  await Otp.deleteMany({ phone });
  const token = user.signToken();
  success(res, { token, user: user.toSafeJSON() }, 'Logged in successfully');
});

const passwordLogin = asyncHandler(async (req, res) => {
  const { phone, password } = req.body;
  const user = await User.findOne({ phone });
  if (!user || !(await user.comparePassword(password))) {
    throw new ApiError(401, 'Invalid phone or password');
  }

  if (['seller', 'delivery'].includes(user.role)) {
    user.role = 'customer';
    await user.save();
  } else if (!['customer', 'admin'].includes(user.role)) {
    throw new ApiError(403, 'Only user and admin accounts are available');
  }

  const token = user.signToken();
  success(res, { token, user: user.toSafeJSON() }, 'Logged in successfully');
});

const me = asyncHandler(async (req, res) => {
  success(res, { user: req.user.toSafeJSON() });
});

const applyReferral = asyncHandler(async (req, res) => {
  const { code } = req.body;
  if (!code) throw new ApiError(400, 'Referral code is required');
  if (req.user.referredBy) throw new ApiError(400, 'Referral has already been applied');
  const referrer = await User.findOne({ referralCode: code.toUpperCase() });
  if (!referrer || String(referrer._id) === String(req.user._id)) throw new ApiError(404, 'Invalid referral code');
  req.user.referredBy = referrer._id;
  req.user.rewardPoints = (req.user.rewardPoints || 0) + 50;
  referrer.rewardPoints = (referrer.rewardPoints || 0) + 100;
  await Promise.all([req.user.save(), referrer.save()]);
  success(res, { rewardPoints: req.user.rewardPoints }, 'Referral reward applied');
});

const updateProfile = asyncHandler(async (req, res) => {
  const { name, email, language, avatar } = req.body;
  if (name) req.user.name = name;
  if (email) req.user.email = email;
  if (language) req.user.language = language;
  if (avatar) req.user.avatar = avatar;
  await req.user.save();
  success(res, { user: req.user.toSafeJSON() }, 'Profile updated');
});

const addAddress = asyncHandler(async (req, res) => {
  if (req.body.isDefault) {
    req.user.addresses.forEach((item) => {
      item.isDefault = false;
    });
  }
  req.user.addresses.push(req.body);
  await req.user.save();
  success(res, { addresses: req.user.addresses }, 'Address saved', 201);
});

module.exports = {
  sendOtp,
  verifyOtp,
  passwordLogin,
  me,
  updateProfile,
  addAddress,
  applyReferral,
};
