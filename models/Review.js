const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    rating: { type: Number, min: 1, max: 5, required: true },
    qualityRating: { type: Number, min: 1, max: 5 },
    sellerRating: { type: Number, min: 1, max: 5 },
    deliveryRating: { type: Number, min: 1, max: 5 },
    comment: String,
    images: [String],
    verifiedPurchase: { type: Boolean, default: true },
    isVisible: { type: Boolean, default: true },
    sellerReply: {
      text: String,
      at: Date,
    },
  },
  { timestamps: true }
);

reviewSchema.index({ product: 1, customer: 1, order: 1 }, { unique: true });

module.exports = mongoose.model('Review', reviewSchema);
