const Order = require('../models/Order');
const Product = require('../models/Product');
const Shop = require('../models/Shop');
const CategorySetting = require('../models/CategorySetting');
const Coupon = require('../models/Coupon');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/response');
const { buildOrderNumber } = require('../utils/orderNumber');
const {
  notifyNewOrder,
  notifyAdmins,
  notifyOrderStatus,
  notifyLowStock,
} = require('../services/notificationService');
const OrderActivity = require('../models/OrderActivity');
const {
  applyStatusChange,
  normalizeTargetStatus,
  resolveOrderStatus,
  CUSTOMER_CANCEL,
} = require('../services/orderLifecycle');

const createSingleOrder = async ({
  customer,
  shopId,
  items,
  address,
  deliveryType,
  paymentMethod,
  notes,
  couponCode,
  clientRequestId,
  deliveryFee: requestedDeliveryFee,
}) => {
  if (paymentMethod !== 'cod') throw new ApiError(400, 'Only cash on delivery is available');

  if (clientRequestId) {
    const existing = await Order.findOne({ customer, clientRequestId });
    if (existing) {
      const responseOrder = existing.toObject();
      delete responseOrder.deliveryOtp;
      return { order: responseOrder, alreadyPlaced: true };
    }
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

  const deliveryFee = requestedDeliveryFee
    ?? (deliveryType === 'pickup' || subtotal >= 499 ? 0 : 49);
  const setting = await CategorySetting.findOne({ key: shop.category });
  const commissionPercent = setting?.commissionPercent || 8;
  const total = subtotal + deliveryFee - discount;
  const commission = Number(((subtotal * commissionPercent) / 100).toFixed(2));

  const reservedItems = [];
  const lowStockProducts = [];
  try {
    for (const item of orderItems) {
      const reserved = await Product.findOneAndUpdate(
        { _id: item.product, stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity } },
        { new: true }
      );
      if (!reserved) throw new ApiError(400, `${item.name} does not have enough stock`);
      reservedItems.push(item);
      if (reserved.stock <= 5 && reserved.stock + item.quantity > 5) {
        lowStockProducts.push({ product: reserved, stock: reserved.stock });
      }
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
      customer,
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
      const existing = await Order.findOne({ customer, clientRequestId });
      if (existing) {
        const responseOrder = existing.toObject();
        delete responseOrder.deliveryOtp;
        return { order: responseOrder, alreadyPlaced: true };
      }
    }
    throw error;
  }

  await OrderActivity.create({
    order: order._id,
    previousStatus: null,
    newStatus: 'NEW_ORDER',
    updatedBy: customer,
    actorRole: 'customer',
    remarks: 'Order placed',
  });

  try {
    await notifyNewOrder(order);
  } catch (error) {
    console.error(`Could not dispatch new-order notifications (${order.orderNumber}): ${error.message}`);
  }
  await Promise.all(
    lowStockProducts.map(async ({ product, stock }) => {
      try {
        await notifyLowStock(product, stock);
      } catch (error) {
        console.error(`Could not save low-stock notification (${product._id}): ${error.message}`);
      }
    })
  );
  const responseOrder = order.toObject();
  delete responseOrder.deliveryOtp;
  return { order: responseOrder, alreadyPlaced: false };
};

const createOrder = asyncHandler(async (req, res) => {
  const result = await createSingleOrder({
    ...req.body,
    customer: req.user._id,
  });
  success(
    res,
    { order: result.order },
    result.alreadyPlaced ? 'Order already placed' : 'Order placed successfully',
    result.alreadyPlaced ? 200 : 201
  );
});

const createCheckout = asyncHandler(async (req, res) => {
  const { orders, address, deliveryType, paymentMethod, notes, couponCode, checkoutAttemptId } = req.body;
  if (paymentMethod !== 'cod') throw new ApiError(400, 'Only cash on delivery is available');

  const orderedShops = [...orders].sort((a, b) => (a.shopId < b.shopId ? -1 : a.shopId > b.shopId ? 1 : 0));
  const shopIds = orderedShops.map((order) => order.shopId);
  if (new Set(shopIds).size !== shopIds.length) {
    throw new ApiError(400, 'Add each shop only once to checkout');
  }

  const cartItems = orderedShops.flatMap((order) => order.items);
  const productIds = cartItems.map((item) => item.productId);
  if (new Set(productIds).size !== productIds.length) {
    throw new ApiError(400, 'A product can only appear once in checkout');
  }

  const [shops, products] = await Promise.all([
    Shop.find({ _id: { $in: shopIds }, isActive: true, isVerified: true }),
    Product.find({ _id: { $in: productIds }, isActive: true }),
  ]);
  if (shops.length !== shopIds.length) {
    throw new ApiError(400, 'One or more shops are unavailable for orders');
  }
  if (products.length !== productIds.length) {
    throw new ApiError(400, 'One or more products are unavailable');
  }

  const shopById = new Map(shops.map((shop) => [String(shop._id), shop]));
  const productById = new Map(products.map((product) => [String(product._id), product]));
  let cartSubtotal = 0;
  for (const order of orderedShops) {
    const shop = shopById.get(order.shopId);
    for (const item of order.items) {
      const product = productById.get(item.productId);
      if (!product || String(product.shop) !== order.shopId) {
        throw new ApiError(400, 'One or more products are unavailable');
      }
      cartSubtotal += product.price * item.quantity;
    }

    const shopSubtotal = order.items.reduce(
      (sum, item) => sum + productById.get(item.productId).price * item.quantity,
      0
    );
    if (shopSubtotal < shop.minOrderAmount) {
      throw new ApiError(400, `Minimum order amount is ₹${shop.minOrderAmount}`);
    }
  }

  const shippingFee = deliveryType === 'pickup' || cartSubtotal >= 499 ? 0 : 49;
  const results = [];
  for (const [index, order] of orderedShops.entries()) {
    results.push(await createSingleOrder({
      ...order,
      customer: req.user._id,
      address,
      deliveryType,
      paymentMethod,
      notes,
      couponCode,
      clientRequestId: `${checkoutAttemptId}-${order.shopId}`,
      deliveryFee: index === 0 ? shippingFee : 0,
    }));
  }

  success(
    res,
    { orders: results.map((result) => result.order) },
    results.every((result) => result.alreadyPlaced) ? 'Orders already placed' : 'Orders placed successfully',
    results.every((result) => result.alreadyPlaced) ? 200 : 201
  );
});

const myOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ customer: req.user._id })
    .select('-deliveryOtp')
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

const getOrder = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id)
    .populate('shop')
    .populate('customer', 'name phone')
    .populate('seller', 'name phone');

  if (!order) throw new ApiError(404, 'Order not found');

  const isOwner =
    String(order.customer._id) === String(req.user._id) ||
    req.user.role === 'admin';
  if (!isOwner) throw new ApiError(403, 'Not allowed to view this order');

  const payload = order.toObject();
  delete payload.deliveryOtp;
  success(res, { order: payload });
});

const updateStatus = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw new ApiError(404, 'Order not found');

  const { status, cancelReason, remarks } = req.body;
  const isAdmin = req.user.role === 'admin';
  const isCustomer = String(order.customer) === String(req.user._id);
  const current = resolveOrderStatus(order);
  const target = normalizeTargetStatus(status);

  if (target === 'CANCELLED' || status === 'cancelled') {
    if (!isCustomer && !isAdmin) throw new ApiError(403, 'Not allowed');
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
    const responseOrder = order.toObject();
    delete responseOrder.deliveryOtp;
    return success(res, { order: responseOrder }, 'Order cancelled');
  }

  if (!isAdmin) throw new ApiError(403, 'Not allowed');

  if (target === 'DELIVERED') order.deliveryOtp = undefined;

  const change = await applyStatusChange(order, {
    nextStatus: target,
    user: req.user,
    remarks: remarks || `Updated by ${req.user.role}`,
  });
  await notifyOrderStatus(order, change.newStatus);
  const responseOrder = order.toObject();
  delete responseOrder.deliveryOtp;
  success(res, { order: responseOrder }, 'Order status updated');
});

const orderTimeline = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw new ApiError(404, 'Order not found');
  const allowed =
    String(order.customer) === String(req.user._id) ||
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
  createCheckout,
  myOrders,
  reorder,
  getOrder,
  updateStatus,
  orderTimeline,
  requestReturn,
};
