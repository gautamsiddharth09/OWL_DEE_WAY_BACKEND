const mongoose = require('mongoose');

const shopSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, unique: true },
    description: String,
    category: {
      type: String,
      enum: ['food', 'gadgets', 'interior'],
      required: true,
    },
    phone: String,
    email: String,
    logo: String,
    coverImage: String,
    address: {
      line1: String,
      area: String,
      city: { type: String, default: 'Patna' },
      pincode: String,
    },
    location: {
      type: { type: String, enum: ['Point'], default: 'Point' },
      coordinates: { type: [Number], default: [85.1376, 25.5941] },
    },
    deliveryRadiusKm: { type: Number, default: 8 },
    deliveryFee: { type: Number, default: 30 },
    minOrderAmount: { type: Number, default: 0 },
    deliveryOptions: {
      sellerManaged: { type: Boolean, default: true },
      platformManaged: { type: Boolean, default: true },
      pickup: { type: Boolean, default: true },
    },
    rating: { type: Number, default: 0 },
    reviewCount: { type: Number, default: 0 },
    isVerified: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    isSuspended: { type: Boolean, default: false },
    verificationStatus: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
    },
    performanceScore: { type: Number, default: 80 },
    openingHours: { type: String, default: '9:00 AM - 9:00 PM' },
  },
  { timestamps: true }
);

shopSchema.index({ location: '2dsphere' });
shopSchema.index({ name: 'text', description: 'text' });

module.exports = mongoose.model('Shop', shopSchema);
