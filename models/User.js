const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const env = require('../config/env');

const addressSchema = new mongoose.Schema(
  {
    label: { type: String, default: 'Home' },
    name: String,
    phone: String,
    line1: { type: String, required: true },
    area: String,
    city: { type: String, default: 'Patna' },
    pincode: String,
    landmark: String,
    lat: Number,
    lng: Number,
    isDefault: { type: Boolean, default: false },
  },
  { _id: true }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: 'Guest' },
    phone: { type: String, trim: true },
    mobileNumber: { type: String, trim: true },
    customerId: String,
    email: { type: String, lowercase: true, trim: true },
    passwordHash: { type: String, select: false },
    passwordResetTokenHash: { type: String, select: false },
    passwordResetExpiresAt: { type: Date, select: false },
    googleId: String,
    emailVerified: { type: Boolean, default: false },
    authProvider: { type: String, enum: ['email', 'google'] },
    sessionVersion: { type: Number, default: 0 },
    role: {
      type: String,
      enum: ['customer', 'admin'],
      default: 'customer',
    },
    avatar: String,
    language: { type: String, enum: ['en', 'hi'], default: 'en' },
    isActive: { type: Boolean, default: true },
    wishlist: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
    addresses: [addressSchema],
    recentlyViewed: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
    referralCode: { type: String, unique: true, sparse: true },
    referredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    rewardPoints: { type: Number, default: 0 },
  },
  { timestamps: true }
);

userSchema.index({ phone: 1 }, { unique: true, sparse: true });
userSchema.index({ mobileNumber: 1 }, { unique: true, sparse: true });
userSchema.index({ customerId: 1 }, { unique: true, sparse: true });
userSchema.index({ email: 1 }, { unique: true, sparse: true });
userSchema.index({ googleId: 1 }, { unique: true, sparse: true });

userSchema.methods.signToken = function signToken(expiresIn = env.sessionExpiresIn) {
  return jwt.sign({ id: this._id, role: this.role, sessionVersion: this.sessionVersion || 0 }, env.jwtSecret, {
    expiresIn,
  });
};

userSchema.methods.comparePassword = function comparePassword(password) {
  return bcrypt.compare(password, this.passwordHash || '');
};

userSchema.statics.hashPassword = function hashPassword(password) {
  return bcrypt.hash(password, 12);
};

userSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    customerId: this.customerId,
    name: this.name,
    phone: this.phone || this.mobileNumber,
    mobileNumber: this.mobileNumber || this.phone,
    email: this.email,
    emailVerified: this.emailVerified,
    authProvider: this.authProvider,
    role: this.role,
    avatar: this.avatar,
    profilePicture: this.avatar,
    language: this.language,
    addresses: this.addresses,
    wishlist: this.wishlist,
  };
};

module.exports = mongoose.model('User', userSchema);
