const Order = require('../models/Order');
const Product = require('../models/Product');
const Shop = require('../models/Shop');
const CategorySetting = require('../models/CategorySetting');
const Coupon = require('../models/Coupon');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/response');
const { buildOrderNumber } = require('../utils/orderNumber');
const { notifyNewOrder, notifyAdmins, notifyOrderStatus } = require('../services/notificationService');
const OrderActivity = require('../models/OrderActivity');
const { applyStatusChange, resolveOrderStatus, CUSTOMER_CANCEL } = require('../services/orderLifecycle');

const createOrder = asyncHandler(async (req, res) => {
  const { shopId, items, address, deliveryType, paymentMethod, notes, couponCode, clientRequestId } = req.body;
  if (paymentMethod !== 'cod') throw new ApiError(400, 'Only cash on delivery is available');

  if (clientRequestId) {
    const existing = await Order.findOne({ customer: req.user._id, clientRequestId });
    if (existing) return success(res, { order: existing }, 'Order already placed');
  }
  const shop = await Shop.findById(shopId);
  if (!shop || !shop.isActive || !shop.isVerified) {
    throw new ApiError(400, 'This shop is not available for orders yet');
  }

  const productIds = items.map((item) => item.productId);
  const products = await Product.find({ _id: { $in: productIds }, shop: shopId, isActive: true });
  if (products.length !== items.length) {
    throw new ApiError(400, 'One or more products are unavailable');
  }

  const orderItems = items.map((item) => {
    const product = products.find((p) => String(p._id) === item.productId);
    if (product.stock < item.quantity) {
      throw new ApiError(400, `${product.name} does not have enough stock`);
    }
    return {
      product: product._id,
      name: product.name,
      sku: product.sku || '',
      image: product.images[0],
      price: product.price,
      quantity: item.quantity,
      customNote: item.customNote,
    };
  });

  const subtotal = orderItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  if (subtotal < shop.minOrderAmount) {
    throw new ApiError(400, `Minimum order amount is ₹${shop.minOrderAmount}`);
  }

  let discount = 0;
  if (couponCode) {
    const coupon = await Coupon.findOne({ code: couponCode.toUpperCase(), isActive: true });
    if (!coupon) throw new ApiError(400, 'Invalid coupon code');
    if (coupon.expiresAt && coupon.expiresAt < new Date()) throw new ApiError(400, 'Coupon has expired');
    if (coupon.usedCount >= coupon.usageLimit) throw new ApiError(400, 'Coupon usage limit reached');
    if (subtotal < coupon.minOrderAmount) throw new ApiError(400, `Minimum order amount is ₹${coupon.minOrderAmount}`);
    if (coupon.category !== 'all' && coupon.category !== shop.category) throw new ApiError(400, 'Coupon is not valid for this category');
    discount = coupon.discountType === 'percent'
      ? Number(((subtotal * coupon.discountValue) / 100).toFixed(2))
      : coupon.discountValue;
    discount = Math.min(discount, subtotal);
    await Coupon.updateOne({ _id: coupon._id }, { $inc: { usedCount: 1 } });
  }

  const deliveryFee = deliveryType === 'pickup' ? 0 : shop.deliveryFee;
  const setting = await CategorySetting.findOne({ key: shop.category });
  const commissionPercent = setting?.commissionPercent || 8;
  const total = subtotal + deliveryFee - discount;
  const commission = Number(((subtotal * commissionPercent) / 100).toFixed(2));

  const reservedItems = [];
  try {
    for (const item of orderItems) {
      const reserved = await Product.findOneAndUpdate(
        { _id: item.product, stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity } },
        { new: true }
      );
      if (!reserved) throw new ApiError(400, `${item.name} does not have enough stock`);
      reservedItems.push(item);
    }
  } catch (error) {
    await Promise.all(
      reservedItems.map((item) => Product.findByIdAndUpdate(item.product, { $inc: { stock: item.quantity } }))
    );
    throw error;
  }

  let order;
  try {
    order = await Order.create({
      orderNumber: buildOrderNumber(),
      customer: req.user._id,
      shop: shop._id,
      seller: shop.owner,
      items: orderItems,
      address,
      deliveryType,
      paymentMethod,
      paymentStatus: 'pending',
      pricing: { subtotal, deliveryFee, discount, total, commission },
      couponCode: couponCode?.toUpperCase(),
      status: 'seller_notified',
      orderStatus: 'NEW_ORDER',
      clientRequestId: clientRequestId || undefined,
      inventoryHeld: true,
      notes,
      deliveryOtp: String(Math.floor(1000 + Math.random() * 9000)),
      timeline: [
        { status: 'received', note: 'Order placed by customer' },
        { status: 'seller_notified', note: 'Waiting for admin review' },
      ],
    });
  } catch (error) {
    await Promise.all(
      reservedItems.map((item) => Product.findByIdAndUpdate(item.product, { $inc: { stock: item.quantity } }))
    );
    if (error.code === 11000 && clientRequestId) {
      const existing = await Order.findOne({ customer: req.user._id, clientRequestId });
      if (existing) return success(res, { order: existing }, 'Order already placed');
    }
    throw error;
  }

  await OrderActivity.create({
    order: order._id,
    previousStatus: null,
    newStatus: 'NEW_ORDER',
    updatedBy: req.user._id,
    actorRole: 'customer',
    remarks: 'Order placed',
  });

  try {
    await notifyNewOrder(order);
  } catch (error) {
    console.error(`Could not dispatch new-order notifications (${order.orderNumber}): ${error.message}`);
  }
  success(res, { order }, 'Order placed successfully', 201);
});

const myOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ customer: req.user._id })
    .populate('shop', 'name logo')
    .sort({ createdAt: -1 });
  success(res, { items: orders });
});

const reorder = asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, customer: req.user._id }).populate('items.product');
  if (!order) throw new ApiError(404, 'Order not found');
  const items = order.items
    .filter((item) => item.product?.isActive)
    .map((item) => ({
      productId: item.product._id,
      name: item.product.name,
      price: item.product.price,
      image: item.product.images?.[0],
      quantity: item.quantity,
    }));
  success(res, { shopId: order.shop, items }, 'Reorder items prepared');
});

const deliveryOrders = asyncHandler(async (req, res) => {
  if (!['delivery', 'admin'].includes(req.user.role)) throw new ApiError(403, 'Not allowed');
  const filter = req.user.role === 'delivery'
    ? { $or: [{ deliveryPartner: req.user._id }, { status: 'ready', deliveryType: 'platform' }] }
    : { deliveryType: 'platform' };
  const items = await Order.find(filter)
    .populate('customer', 'name phone')
    .populate('shop', 'name address')
    .sort({ createdAt: -1 });
  success(res, { items });
});

const getOrder = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id)
    .populate('shop')
    .populate('customer', 'name phone')
    .populate('seller', 'name phone');

  if (!order) throw new ApiError(404, 'Order not found');

  const isOwner =
    String(order.customer._id) === String(req.user._id) ||
    String(order.seller._id) === String(req.user._id) ||
    req.user.role === 'admin';
  if (!isOwner) throw new ApiError(403, 'Not allowed to view this order');

  const payload = order.toObject();
  if (req.user.role === 'customer') delete payload.deliveryOtp;
  success(res, { order: payload });
});

const updateStatus = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw new ApiError(404, 'Order not found');

  const { status, cancelReason, deliveryPartnerId, remarks } = req.body;
  const isSeller = String(order.seller) === String(req.user._id);
  const isAdmin = req.user.role === 'admin';
  const isCustomer = String(order.customer) === String(req.user._id);
  const current = resolveOrderStatus(order);
  const target = status === 'cancelled' ? 'CANCELLED' : status;

  if (target === 'CANCELLED' || status === 'cancelled') {
    if (!isCustomer && !isSeller && !isAdmin) throw new ApiError(403, 'Not allowed');
    if (isCustomer && !CUSTOMER_CANCEL.includes(current)) {
      throw new ApiError(400, 'This order can no longer be cancelled');
    }
    order.cancellationDetails = {
      reason: cancelReason || remarks || 'Order cancelled',
      cancelledBy: req.user._id,
      at: new Date(),
    };
    order.cancelReason = cancelReason || remarks;
    await applyStatusChange(order, {
      nextStatus: 'CANCELLED',
      user: req.user,
      remarks: cancelReason || remarks || 'Order cancelled',
    });
    await notifyOrderStatus(order, 'CANCELLED');
    await notifyAdmins({
      title: 'Order cancellation',
      body: `${order.orderNumber} was cancelled`,
      type: 'order',
      data: { orderId: order._id, url: `/admin/orders/${order._id}` },
    });
    return success(res, { order }, 'Order cancelled');
  }

  if (!isSeller && !isAdmin) throw new ApiError(403, 'Not allowed');

  if (deliveryPartnerId) {
    if (!isAdmin) throw new ApiError(403, 'Not allowed');
    const deliveryUser = await User.findOne({ _id: deliveryPartnerId, role: 'delivery', isActive: true });
    if (!deliveryUser) throw new ApiError(400, 'Invalid delivery partner');
    order.deliveryPartner = deliveryPartnerId;
  }

  const change = await applyStatusChange(order, {
    nextStatus: target,
    user: req.user,
    remarks: remarks || `Updated by ${req.user.role}`,
  });
  await notifyOrderStatus(order, change.newStatus);
  success(res, { order }, 'Order status updated');
});

const orderTimeline = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw new ApiError(404, 'Order not found');
  const allowed =
    String(order.customer) === String(req.user._id) ||
    String(order.seller) === String(req.user._id) ||
    req.user.role === 'admin';
  if (!allowed) throw new ApiError(403, 'Not allowed to view this order');
  const items = await OrderActivity.find({ order: order._id }).populate('updatedBy', 'name role').sort({ createdAt: 1 });
  success(res, { items, orderStatus: resolveOrderStatus(order) });
});

const requestReturn = asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, customer: req.user._id });
  if (!order) throw new ApiError(404, 'Order not found');
  if (!req.body.reason || String(req.body.reason).trim().length < 3) {
    throw new ApiError(400, 'Add a short reason for the return');
  }
  if (resolveOrderStatus(order) !== 'DELIVERED') {
    throw new ApiError(400, 'Only delivered orders can be returned');
  }
  order.returnDetails = {
    reason: req.body.reason,
    requestedAt: new Date(),
  };
  await applyStatusChange(order, {
    nextStatus: 'RETURN_REQUESTED',
    user: req.user,
    remarks: req.body.reason,
  });
  await notifyAdmins({
    title: 'Return request',
    body: `${order.orderNumber}: ${req.body.reason}`,
    type: 'return',
    data: { orderId: order._id, url: `/admin/orders/${order._id}` },
  });
  success(res, { order }, 'Return requested');
});

module.exports = {
  createOrder,
  myOrders,
  reorder,
  deliveryOrders,
  getOrder,
  updateStatus,
  orderTimeline,
  requestReturn,
};
