const mongoose = require('mongoose');

const productSchema = new mongoose.Schema(
  {
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true },
    slug: String,
    description: String,
    category: {
      type: String,
      enum: ['food', 'gadgets', 'interior'],
      required: true,
    },
    subcategory: String,
    sku: { type: String, trim: true },
    images: [{ type: String }],
    price: { type: Number, required: true },
    mrp: Number,
    unit: { type: String, default: 'piece' },
    stock: { type: Number, default: 20 },
    tags: [String],
    attributes: mongoose.Schema.Types.Mixed,
    rating: { type: Number, default: 0 },
    reviewCount: { type: Number, default: 0 },
    isApproved: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
    isFeatured: { type: Boolean, default: false },
    deliveryAvailable: { type: Boolean, default: true },
    customizable: { type: Boolean, default: false },
  },
  { timestamps: true }
);

productSchema.index({ name: 'text', description: 'text', tags: 'text', subcategory: 'text' });
productSchema.index({ category: 1, isApproved: 1, isActive: 1 });

productSchema.virtual('discountPercent').get(function discountPercent() {
  if (!this.mrp || this.mrp <= this.price) return 0;
  return Math.round(((this.mrp - this.price) / this.mrp) * 100);
});

productSchema.set('toJSON', { virtuals: true });
productSchema.set('toObject', { virtuals: true });

module.exports = mongoose.model('Product', productSchema);
