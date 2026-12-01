const mongoose = require('mongoose');

const orderItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    name: String,
    sku: String,
    image: String,
    price: Number,
    quantity: Number,
    customNote: String,
  },
  { _id: false }
);

const timelineSchema = new mongoose.Schema(
  {
    status: String,
    note: String,
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, unique: true, required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    items: [orderItemSchema],
    address: mongoose.Schema.Types.Mixed,
    deliveryType: {
      type: String,
      enum: ['seller', 'platform', 'pickup'],
      default: 'seller',
    },
    status: {
      type: String,
      enum: [
        'received',
        'seller_notified',
        'accepted',
        'preparing',
        'ready',
        'out_for_delivery',
        'delivered',
        'cancelled',
      ],
      default: 'seller_notified',
    },
    orderStatus: {
      type: String,
      enum: [
        'NEW_ORDER',
        'PENDING',
        'CONFIRMED',
        'PROCESSING',
        'PACKED',
        'SHIPPED',
        'OUT_FOR_DELIVERY',
        'DELIVERED',
        'REJECTED',
        'CANCELLED',
        'DELIVERY_FAILED',
        'RETURN_REQUESTED',
        'RETURN_APPROVED',
        'RETURNED',
        'REFUND_INITIATED',
        'REFUNDED',
      ],
      default: 'NEW_ORDER',
    },
    paymentMethod: {
      type: String,
      enum: ['upi', 'card', 'razorpay', 'cod'],
      default: 'cod',
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'paid', 'refunded', 'failed'],
      default: 'pending',
    },
    transactionId: String,
    clientRequestId: String,
    inventoryHeld: { type: Boolean, default: false },
    shippingDetails: {
      courierName: String,
      trackingNumber: String,
      trackingUrl: String,
      shippedAt: Date,
      expectedDeliveryAt: Date,
      notes: String,
    },
    cancellationDetails: {
      reason: String,
      cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      at: Date,
    },
    returnDetails: {
      reason: String,
      requestedAt: Date,
      decidedAt: Date,
      note: String,
    },
    pricing: {
      subtotal: Number,
      deliveryFee: Number,
      discount: { type: Number, default: 0 },
      total: Number,
      commission: { type: Number, default: 0 },
    },
    timeline: [timelineSchema],
    deliveryPartner: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    deliveryOtp: String,
    cancelReason: String,
    notes: String,
    couponCode: String,
  },
  { timestamps: true, optimisticConcurrency: true }
);

orderSchema.index({ orderStatus: 1, createdAt: -1 });
orderSchema.index({ customer: 1, clientRequestId: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('Order', orderSchema);
