const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User');
const Otp = require('../models/Otp');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/response');
const { sendMail, isMailConfigured } = require('../services/mailService');
const { notifyAdmins } = require('../services/notificationService');

const googleClient = new OAuth2Client(env.googleClientId);
const normalizeEmail = (email) => String(email || '').trim().toLowerCase();
const hashResetToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const cookieOptions = {
  httpOnly: true,
  secure: env.authCookieSecure,
  sameSite: env.authCookieSameSite,
  path: '/',
};
const registrationCookieName = `${env.authCookieName}_registration`;
const registrationCookieOptions = { ...cookieOptions, path: '/api/auth' };
const otpLifetimeMs = 5 * 60 * 1000;
const otpCooldownMs = 45 * 1000;
const otpWindowMs = 60 * 60 * 1000;
const maxOtpSendsPerWindow = 5;
const maxOtpAttempts = 5;
const registrationProofLifetime = '10m';

const createCustomerId = () => `ODW${crypto.randomBytes(8).toString('hex').toUpperCase()}`;

const setSession = (res, user, rememberMe = false) => {
  const expiresIn = rememberMe ? env.rememberedSessionExpiresIn : env.sessionExpiresIn;
  const token = user.signToken(expiresIn);
  res.cookie(env.authCookieName, token, {
    ...cookieOptions,
    ...(rememberMe ? { maxAge: 30 * 24 * 60 * 60 * 1000 } : {}),
  });
  return user.toSafeJSON();
};

const setRegistrationProof = (res, claims) => {
  const token = jwt.sign(
    { ...claims, purpose: 'customer-registration' },
    env.jwtSecret,
    { expiresIn: registrationProofLifetime }
  );
  res.cookie(registrationCookieName, token, {
    ...registrationCookieOptions,
    maxAge: 10 * 60 * 1000,
  });
};

const clearRegistrationProof = (res) => {
  res.clearCookie(registrationCookieName, registrationCookieOptions);
};

const hashEmailOtp = (email, otp) => (
  crypto.createHmac('sha256', env.jwtSecret).update(`${email}:${otp}`).digest('hex')
);

const sendRegistrationOtp = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  if (!isMailConfigured()) throw new ApiError(503, 'Email delivery is not configured. Please try again later.');

  const now = new Date();
  const existing = await Otp.findOne({ email });
  let windowStartedAt = now;
  let sendCount = 1;
  let otpRecord;

  if (existing) {
    const timeSinceLastSend = now.getTime() - existing.lastSentAt.getTime();
    if (timeSinceLastSend < otpCooldownMs) {
      throw new ApiError(429, 'Please wait before requesting another code', {
        retryAfterSeconds: Math.ceil((otpCooldownMs - timeSinceLastSend) / 1000),
      });
    }

    const inWindow = now.getTime() - existing.windowStartedAt.getTime() < otpWindowMs;
    if (inWindow && existing.sendCount >= maxOtpSendsPerWindow) {
      throw new ApiError(429, 'Too many codes requested. Please try again later.');
    }
    windowStartedAt = inWindow ? existing.windowStartedAt : now;
    sendCount = inWindow ? existing.sendCount + 1 : 1;
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const otpHash = hashEmailOtp(email, code);
  const otpData = {
    otpHash,
    expiresAt: new Date(now.getTime() + otpLifetimeMs),
    attempts: 0,
    lastSentAt: now,
    windowStartedAt,
    sendCount,
    purgeAt: new Date(windowStartedAt.getTime() + otpWindowMs + 60 * 1000),
  };

  try {
    if (existing) {
      otpRecord = await Otp.findOneAndUpdate(
        { _id: existing._id, lastSentAt: existing.lastSentAt },
        { $set: otpData, $unset: { verifiedAt: 1 } },
        { new: true }
      );
      if (!otpRecord) throw new ApiError(429, 'Please wait before requesting another code');
    } else {
      otpRecord = await Otp.create({ email, ...otpData });
    }
  } catch (error) {
    if (error.code === 11000) throw new ApiError(429, 'Please wait before requesting another code');
    throw error;
  }

  try {
    await sendMail({
      to: email,
      subject: 'Your OWL DEE WAY email verification code',
      text: `Your verification code is ${code}. It expires in 5 minutes. Do not share this code with anyone.`,
      html: `<p>Your OWL DEE WAY verification code is:</p><p style="font-size:24px;font-weight:bold;letter-spacing:6px">${code}</p><p>This code expires in 5 minutes. Do not share it with anyone.</p>`,
    });
  } catch (error) {
    await Otp.updateOne(
      { _id: otpRecord._id, otpHash },
      { $unset: { otpHash: 1 }, $set: { expiresAt: new Date() } }
    );
    console.error(`Email verification code delivery failed: ${error.message}`);
    throw new ApiError(503, 'Could not send the verification email. Please try again later.');
  }

  clearRegistrationProof(res);
  success(res, { email, expiresIn: 300, resendAfterSeconds: 45 }, 'Verification code sent');
});

const verifyRegistrationOtp = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const now = new Date();
  const record = await Otp.findOne({ email });
  if (!record || record.verifiedAt || record.expiresAt <= now || !record.otpHash) {
    throw new ApiError(400, 'This verification code is invalid or has expired');
  }
  if (record.attempts >= maxOtpAttempts) {
    throw new ApiError(429, 'Too many incorrect codes. Request a new code to continue.');
  }

  const expectedHash = Buffer.from(record.otpHash, 'hex');
  const providedHash = Buffer.from(hashEmailOtp(email, req.body.otp), 'hex');
  if (
    expectedHash.length !== providedHash.length
    || !crypto.timingSafeEqual(expectedHash, providedHash)
  ) {
    const updated = await Otp.updateOne(
      { _id: record._id, attempts: { $lt: maxOtpAttempts } },
      { $inc: { attempts: 1 } }
    );
    if (!updated.modifiedCount || record.attempts + 1 >= maxOtpAttempts) {
      throw new ApiError(429, 'Too many incorrect codes. Request a new code to continue.');
    }
    throw new ApiError(400, 'Incorrect verification code');
  }

  const verified = await Otp.findOneAndUpdate(
    {
      _id: record._id,
      otpHash: record.otpHash,
      expiresAt: { $gt: now },
      verifiedAt: { $exists: false },
    },
    { $set: { verifiedAt: now, expiresAt: now }, $unset: { otpHash: 1 } },
    { new: true }
  );
  if (!verified) throw new ApiError(400, 'This verification code is invalid or has expired');

  const user = await User.findOne({ email });
  if (user) {
    if (user.role !== 'customer') throw new ApiError(403, 'Use the admin sign-in page to access this account');
    if (!user.isActive) throw new ApiError(401, 'Account is not available');
    user.emailVerified = true;
    user.authProvider = 'email';
    await user.save();
    clearRegistrationProof(res);
    return success(
      res,
      { user: setSession(res, user, true), existingCustomer: true },
      'Signed in successfully'
    );
  }

  setRegistrationProof(res, { email, registrationMethod: 'email-otp' });
  success(res, { requiresMobileNumber: true, email }, 'Email verified successfully');
});

const registerCustomer = asyncHandler(async (req, res) => {
  let proof;
  try {
    proof = jwt.verify(req.cookies?.[registrationCookieName], env.jwtSecret);
  } catch {
    throw new ApiError(401, 'Email verification expired. Please start registration again.');
  }
  if (proof.purpose !== 'customer-registration' || !proof.email) {
    throw new ApiError(401, 'Email verification expired. Please start registration again.');
  }

  const email = normalizeEmail(proof.email);
  if (proof.registrationMethod !== 'email-otp') {
    throw new ApiError(401, 'Email verification expired. Please start registration again.');
  }
  const verifiedOtp = await Otp.exists({
    email,
    verifiedAt: { $gte: new Date(Date.now() - 10 * 60 * 1000) },
  });
  if (!verifiedOtp) throw new ApiError(401, 'Email verification expired. Please verify your email again.');

  const existingUser = await User.findOne({ email });
  if (existingUser) {
    if (existingUser.role !== 'customer') throw new ApiError(403, 'Use the admin sign-in page to access this account');
    if (!existingUser.isActive) throw new ApiError(401, 'Account is not available');
    existingUser.emailVerified = true;
    existingUser.authProvider = 'email';
    await existingUser.save();
    clearRegistrationProof(res);
    return success(
      res,
      { user: setSession(res, existingUser, true), existingCustomer: true },
      'Signed in successfully'
    );
  }
  if (await User.exists({ $or: [{ phone: req.body.mobileNumber }, { mobileNumber: req.body.mobileNumber }] })) {
    throw new ApiError(409, 'This mobile number is already associated with an account');
  }

  let user;
  try {
    user = await User.create({
      customerId: createCustomerId(),
      name: 'Customer',
      email,
      emailVerified: true,
      authProvider: 'email',
      phone: req.body.mobileNumber,
      mobileNumber: req.body.mobileNumber,
      role: 'customer',
    });
  } catch (error) {
    if (error.code === 11000) {
      if (error.keyPattern?.email) {
        const existingUser = await User.findOne({ email });
        if (existingUser) {
          if (existingUser.role !== 'customer') throw new ApiError(403, 'Use the admin sign-in page to access this account');
          if (!existingUser.isActive) throw new ApiError(401, 'Account is not available');
          existingUser.emailVerified = true;
          existingUser.authProvider = 'email';
          await existingUser.save();
          clearRegistrationProof(res);
          return success(
            res,
            { user: setSession(res, existingUser, true), existingCustomer: true },
            'Signed in successfully'
          );
        }
        throw new ApiError(409, 'Could not create the account. Please try again.');
      }
      if (error.keyPattern?.phone || error.keyPattern?.mobileNumber) {
        throw new ApiError(409, 'This mobile number is already associated with an account');
      }
      throw new ApiError(409, 'Could not create the account. Please try again.');
    }
    throw error;
  }
  try {
    await notifyAdmins({
      title: 'New customer registration',
      body: `A new customer account was created for ${email}.`,
      type: 'registration',
      data: { customerId: user.customerId, url: '/admin/customers' },
    });
  } catch (error) {
    console.error(`Could not save customer registration notification (${user._id}): ${error.message}`);
  }
  clearRegistrationProof(res);
  success(res, { user: setSession(res, user, true) }, 'Customer account created', 201);
});

const googleIdentity = async (credential) => {
  if (!env.googleClientId) {
    throw new ApiError(503, 'Google sign-in is not configured');
  }

  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: env.googleClientId,
    });
    payload = ticket.getPayload();
  } catch {
    throw new ApiError(401, 'Google sign-in could not be verified');
  }

  if (!payload?.sub || !payload.email || payload.email_verified !== true) {
    throw new ApiError(401, 'A verified Google email is required');
  }

  return {
    googleId: payload.sub,
    email: normalizeEmail(payload.email),
    name: String(payload.name || payload.given_name || 'Customer').trim(),
    avatar: payload.picture,
  };
};

const googleLogin = asyncHandler(async (req, res) => {
  const identity = await googleIdentity(req.body.credential);
  let user = await User.findOne({ googleId: identity.googleId });
  let newCustomer = false;
  if (!user) user = await User.findOne({ email: identity.email });

  if (user) {
    if (user.role !== 'customer') throw new ApiError(403, 'Use the admin sign-in page to access this account');
    if (!user.isActive) throw new ApiError(401, 'Account is not available');
    if (user.googleId && user.googleId !== identity.googleId) {
      throw new ApiError(409, 'This email is linked to another Google account');
    }
    if (user.email !== identity.email) {
      const emailInUse = await User.exists({ email: identity.email, _id: { $ne: user._id } });
      if (emailInUse) throw new ApiError(409, 'This Google email is linked to another account');
      user.email = identity.email;
    }
    user.googleId = identity.googleId;
    user.emailVerified = true;
    user.authProvider = 'google';
    user.avatar = identity.avatar || user.avatar;
    await user.save();
  } else {
    try {
      user = await User.create({
        customerId: createCustomerId(),
        name: identity.name,
        email: identity.email,
        emailVerified: true,
        authProvider: 'google',
        googleId: identity.googleId,
        avatar: identity.avatar,
        role: 'customer',
      });
      newCustomer = true;
      try {
        await notifyAdmins({
          title: 'New customer registration',
          body: `A new customer account was created for ${identity.email}.`,
          type: 'registration',
          data: { customerId: user.customerId, url: '/admin/customers' },
        });
      } catch (error) {
        console.error(`Could not save customer registration notification (${user._id}): ${error.message}`);
      }
    } catch (error) {
      if (error.code !== 11000) throw error;
      user = await User.findOne({
        $or: [{ email: identity.email }, { googleId: identity.googleId }],
      });
      if (!user) throw error;
      if (user.role !== 'customer') throw new ApiError(403, 'Use the admin sign-in page to access this account');
      if (!user.isActive) throw new ApiError(401, 'Account is not available');
      if (user.googleId && user.googleId !== identity.googleId) {
        throw new ApiError(409, 'This email is linked to another Google account');
      }
      user.googleId = identity.googleId;
      user.emailVerified = true;
      user.authProvider = 'google';
      user.avatar = identity.avatar || user.avatar;
      await user.save();
    }
  }

  success(res, { user: setSession(res, user, true), newCustomer }, 'Signed in with Google');
});

const logout = asyncHandler(async (req, res) => {
  if (req.user) {
    req.user.sessionVersion = (req.user.sessionVersion || 0) + 1;
    await req.user.save();
  }
  res.clearCookie(env.authCookieName, cookieOptions);
  clearRegistrationProof(res);
  success(res, {}, 'Logged out successfully');
});

const me = asyncHandler(async (req, res) => {
  success(res, { user: req.user.toSafeJSON() });
});

const adminLogin = asyncHandler(async (req, res) => {
  const user = await User.findOne({
    email: normalizeEmail(req.body.email),
    role: 'admin',
    isActive: true,
  }).select('+passwordHash');
  if (!user || !user.passwordHash || !(await user.comparePassword(req.body.password))) {
    throw new ApiError(401, 'Invalid email or password');
  }
  success(res, { user: setSession(res, user) }, 'Signed in successfully');
});

const forgotAdminPassword = asyncHandler(async (req, res) => {
  if (!isMailConfigured()) {
    throw new ApiError(503, 'Admin password reset email is not configured');
  }
  const user = await User.findOne({
    email: normalizeEmail(req.body.email),
    role: 'admin',
    isActive: true,
  }).select('+passwordResetTokenHash +passwordResetExpiresAt');

  if (user) {
    const token = crypto.randomBytes(32).toString('hex');
    user.passwordResetTokenHash = hashResetToken(token);
    user.passwordResetExpiresAt = new Date(Date.now() + env.adminPasswordResetTtlMinutes * 60 * 1000);
    await user.save();

    const resetUrl = new URL('/admin/reset-password', env.frontendUrl);
    resetUrl.searchParams.set('token', token);
    try {
      await sendMail({
        to: user.email,
        subject: 'Reset your OWL DEE WAY admin password',
        text: `Use this link to reset your admin password. It expires in ${env.adminPasswordResetTtlMinutes} minutes: ${resetUrl.toString()}`,
        html: `<p>A password reset was requested for your OWL DEE WAY admin account.</p><p><a href="${resetUrl.toString()}">Reset admin password</a></p><p>This link expires in ${env.adminPasswordResetTtlMinutes} minutes. If you did not request this, ignore this email.</p>`,
      });
    } catch (error) {
      console.error(`Admin password reset email delivery failed: ${error.message}`);
    }
  }

  success(
    res,
    {},
    'If this address belongs to an active admin, password reset instructions will be sent.'
  );
});

const resetAdminPassword = asyncHandler(async (req, res) => {
  const user = await User.findOne({
    role: 'admin',
    isActive: true,
    passwordResetTokenHash: hashResetToken(req.body.token),
    passwordResetExpiresAt: { $gt: new Date() },
  }).select('+passwordHash +passwordResetTokenHash +passwordResetExpiresAt');
  if (!user) throw new ApiError(400, 'This password reset link is invalid or has expired');

  user.passwordHash = await User.hashPassword(req.body.password);
  user.passwordResetTokenHash = undefined;
  user.passwordResetExpiresAt = undefined;
  user.sessionVersion = (user.sessionVersion || 0) + 1;
  await user.save();
  success(res, {}, 'Admin password reset successfully');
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
  const { name, email, language, avatar, mobileNumber } = req.body;
  if (name) req.user.name = String(name).trim();
  if (email && normalizeEmail(email) !== req.user.email) {
    const normalizedEmail = normalizeEmail(email);
    if (await User.exists({ email: normalizedEmail, _id: { $ne: req.user._id } })) {
      throw new ApiError(409, 'An account already uses this email address');
    }
    req.user.email = normalizedEmail;
    req.user.emailVerified = false;
    req.user.googleId = undefined;
    req.user.authProvider = 'email';
  }
  if (language) req.user.language = language;
  if (avatar) req.user.avatar = avatar;
  if (mobileNumber !== undefined) {
    if (req.user.role !== 'customer') throw new ApiError(403, 'Only customer accounts can update a mobile number');
    if (typeof mobileNumber !== 'string' || !/^[6-9]\d{9}$/.test(mobileNumber)) {
      throw new ApiError(400, 'Enter a valid 10-digit Indian mobile number');
    }
    const existingUser = await User.exists({
      _id: { $ne: req.user._id },
      $or: [{ phone: mobileNumber }, { mobileNumber }],
    });
    if (existingUser) throw new ApiError(409, 'This mobile number is already associated with an account');
    req.user.phone = mobileNumber;
    req.user.mobileNumber = mobileNumber;
  }
  try {
    await req.user.save();
  } catch (error) {
    if (
      error.code === 11000 &&
      (error.keyPattern?.phone || error.keyPattern?.mobileNumber)
    ) {
      throw new ApiError(409, 'This mobile number is already associated with an account');
    }
    throw error;
  }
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
  sendRegistrationOtp,
  verifyRegistrationOtp,
  registerCustomer,
  googleLogin,
  adminLogin,
  forgotAdminPassword,
  resetAdminPassword,
  logout,
  me,
  updateProfile,
  addAddress,
  applyReferral,
};
