const Order = require('../models/Order');
const OrderActivity = require('../models/OrderActivity');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/response');
const { applyStatusChange, resolveOrderStatus, ORDER_STATUSES } = require('../services/orderLifecycle');
const { notifyOrderStatus, notifyAdmins } = require('../services/notificationService');
const User = require('../models/User');

const STATUS_GROUPS = {
  NEW_ORDER: ['NEW_ORDER'],
  PENDING: ['PENDING'],
  CONFIRMED: ['CONFIRMED'],
  PROCESSING: ['PROCESSING'],
  PACKED: ['PACKED'],
  SHIPPED: ['SHIPPED'],
  OUT_FOR_DELIVERY: ['OUT_FOR_DELIVERY'],
  DELIVERY_FAILED: ['DELIVERY_FAILED'],
  DELIVERED: ['DELIVERED'],
  CANCELLED: ['CANCELLED', 'REJECTED'],
  RETURNS: ['RETURN_REQUESTED', 'RETURN_APPROVED', 'RETURNED'],
  REFUNDS: ['REFUND_INITIATED', 'REFUNDED'],
};
const PAYMENT_STATUSES = ['pending', 'paid', 'refunded', 'failed'];

let legacySynced = false;

const ensureLegacyStatuses = async () => {
  if (legacySynced) return;
  const pairs = [
    ['accepted', 'CONFIRMED'],
    ['preparing', 'PROCESSING'],
    ['ready', 'PACKED'],
    ['out_for_delivery', 'OUT_FOR_DELIVERY'],
    ['delivered', 'DELIVERED'],
    ['cancelled', 'CANCELLED'],
    ['received', 'NEW_ORDER'],
    ['seller_notified', 'NEW_ORDER'],
  ];
  for (const [legacy, oms] of pairs) {
    await Order.updateMany(
      { status: legacy, orderStatus: { $exists: false } },
      { $set: { orderStatus: oms, inventoryHeld: !['cancelled', 'delivered'].includes(legacy) } }
    );
  }
  legacySynced = true;
};

const loadOrder = async (id) => {
  const order = await Order.findById(id)
    .populate('customer', 'name phone email')
    .populate('shop', 'name category phone address')
    .populate('seller', 'name phone');
  if (!order) throw new ApiError(404, 'Order not found');
  return order;
};

const buildOrderFilter = async (query) => {
  const filter = {};
  if (query.status) {
    if (STATUS_GROUPS[query.status]) {
      filter.orderStatus = { $in: STATUS_GROUPS[query.status] };
    } else if (ORDER_STATUSES.includes(query.status)) {
      filter.orderStatus = query.status;
    } else {
      throw new ApiError(400, 'Invalid order status filter');
    }
  }

  if (query.paymentStatus) {
    if (!PAYMENT_STATUSES.includes(query.paymentStatus)) {
      throw new ApiError(400, 'Invalid payment status filter');
    }
    filter.paymentStatus = query.paymentStatus;
  }

  const createdAt = {};
  if (query.from) {
    const from = new Date(query.from);
    if (Number.isNaN(from.getTime())) throw new ApiError(400, 'Invalid start date');
    createdAt.$gte = from;
  }
  if (query.to) {
    const to = new Date(query.to);
    if (Number.isNaN(to.getTime())) throw new ApiError(400, 'Invalid end date');
    to.setHours(23, 59, 59, 999);
    createdAt.$lte = to;
  }
  if (createdAt.$gte && createdAt.$lte && createdAt.$gte > createdAt.$lte) {
    throw new ApiError(400, 'Start date must be before end date');
  }
  if (Object.keys(createdAt).length) filter.createdAt = createdAt;

  if (query.q) {
    const term = String(query.q).trim();
    if (term.length > 100) throw new ApiError(400, 'Search query is too long');
    const safeTerm = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const customers = await User.find({
      $or: [
        { name: { $regex: safeTerm, $options: 'i' } },
        { phone: { $regex: safeTerm, $options: 'i' } },
      ],
    }).select('_id');
    filter.$or = [
      { orderNumber: { $regex: safeTerm, $options: 'i' } },
      { customer: { $in: customers.map((user) => user._id) } },
    ];
  }

  return filter;
};

const stats = asyncHandler(async (req, res) => {
  await ensureLegacyStatuses();
  const grouped = await Order.aggregate([
    { $group: { _id: { $ifNull: ['$orderStatus', 'NEW_ORDER'] }, count: { $sum: 1 } } },
  ]);
  const counts = Object.fromEntries(ORDER_STATUSES.map((status) => [status, 0]));
  grouped.forEach((row) => {
    if (counts[row._id] != null) counts[row._id] = row.count;
  });
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  success(res, {
    total,
    counts,
    cards: {
      total,
      newOrders: counts.NEW_ORDER,
      pending: counts.PENDING,
      confirmed: counts.CONFIRMED,
      processing: counts.PROCESSING,
      packed: counts.PACKED,
      shipped: counts.SHIPPED,
      outForDelivery: counts.OUT_FOR_DELIVERY,
      deliveryFailed: counts.DELIVERY_FAILED,
      delivered: counts.DELIVERED,
      cancelled: counts.CANCELLED + counts.REJECTED,
      returns: counts.RETURN_REQUESTED + counts.RETURN_APPROVED + counts.RETURNED,
      refunds: counts.REFUND_INITIATED + counts.REFUNDED,
    },
  });
});

const listOrders = asyncHandler(async (req, res) => {
  await ensureLegacyStatuses();
  const page = Number(req.query.page || 1);
  const limit = Number(req.query.limit || 20);
  if (!Number.isInteger(page) || page < 1) throw new ApiError(400, 'Invalid page number');
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new ApiError(400, 'Page size must be between 1 and 50');
  if (req.query.sort && !['latest', 'oldest'].includes(req.query.sort)) {
    throw new ApiError(400, 'Invalid sort order');
  }
  const filter = await buildOrderFilter(req.query);
  const sort = req.query.sort === 'oldest' ? { createdAt: 1 } : { createdAt: -1 };
  const [items, total] = await Promise.all([
    Order.find(filter)
      .select('-deliveryOtp')
      .populate('customer', 'name phone')
      .populate('shop', 'name')
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit),
    Order.countDocuments(filter),
  ]);

  success(res, {
    items,
    total,
    page,
    pages: Math.ceil(total / limit) || 1,
  });
});

const exportOrders = asyncHandler(async (req, res) => {
  await ensureLegacyStatuses();
  const filter = await buildOrderFilter(req.query);
  const items = await Order.find(filter)
    .populate('customer', 'name phone')
    .sort({ createdAt: -1 })
    .limit(2000);

  const header = [
    'Order ID',
    'Date',
    'Customer',
    'Phone',
    'Products',
    'Quantity',
    'Total',
    'Payment Method',
    'Payment Status',
    'Order Status',
    'Location',
  ];
  const rows = items.map((order) => {
    const location = [order.address?.area, order.address?.city].filter(Boolean).join(', ');
    const products = order.items.map((item) => item.name).join(' | ');
    const qty = order.items.reduce((sum, item) => sum + item.quantity, 0);
    return [
      order.orderNumber,
      order.createdAt?.toISOString(),
      order.customer?.name,
      order.customer?.phone,
      products,
      qty,
      order.pricing?.total,
      order.paymentMethod,
      order.paymentStatus,
      resolveOrderStatus(order),
      location,
    ];
  });
  const csv = [header, ...rows]
    .map((row) => row.map((cell) => {
      const value = String(cell ?? '');
      const safeValue = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
      return `"${safeValue.replace(/"/g, '""')}"`;
    }).join(','))
    .join('\n');

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="owl-dee-way-orders.csv"');
  res.send(csv);
});

const getOrder = asyncHandler(async (req, res) => {
  const order = await loadOrder(req.params.id);
  const timeline = await OrderActivity.find({ order: order._id }).populate('updatedBy', 'name role').sort({ createdAt: 1 });
  const responseOrder = order.toObject();
  delete responseOrder.deliveryOtp;
  success(res, { order: responseOrder, timeline, orderStatus: resolveOrderStatus(order) });
});

const changeStatus = async (req, res, nextStatus, remarks) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw new ApiError(404, 'Order not found');
  if (nextStatus === 'SHIPPED') {
    order.shippingDetails = {
      ...(order.shippingDetails?.toObject ? order.shippingDetails.toObject() : order.shippingDetails || {}),
      shippedAt: new Date(),
    };
  }
  if (nextStatus === 'REJECTED') {
    order.cancellationDetails = {
      reason: remarks || req.body.remarks || 'Rejected by admin',
      cancelledBy: req.user._id,
      at: new Date(),
    };
  }
  const change = await applyStatusChange(order, {
    nextStatus,
    user: req.user,
    remarks: remarks || req.body.remarks,
  });
  await notifyOrderStatus(order, change.newStatus);
  const responseOrder = order.toObject();
  delete responseOrder.deliveryOtp;
  success(res, { order: responseOrder, change }, 'Order updated');
};

const acceptOrder = asyncHandler(async (req, res) => {
  await changeStatus(req, res, 'CONFIRMED', req.body.remarks || 'Order confirmed by admin');
});

const rejectOrder = asyncHandler(async (req, res) => {
  await changeStatus(req, res, 'REJECTED', req.body.remarks || 'Order rejected by admin');
});

const updateStatus = asyncHandler(async (req, res) => {
  await changeStatus(req, res, req.body.status, req.body.remarks);
});

const updateShipping = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw new ApiError(404, 'Order not found');
  const { courierName, trackingNumber, trackingUrl, shippedAt, expectedDeliveryAt, notes } = req.body;
  for (const [label, value] of Object.entries({ courierName, trackingNumber, trackingUrl, notes })) {
    if (value != null && typeof value !== 'string') throw new ApiError(400, `Invalid ${label}`);
  }
  if (trackingUrl) {
    let url;
    try {
      url = new URL(trackingUrl);
    } catch {
      throw new ApiError(400, 'Tracking URL must be a valid HTTP(S) URL');
    }
    if (!['http:', 'https:'].includes(url.protocol)) throw new ApiError(400, 'Tracking URL must be a valid HTTP(S) URL');
  }
  const parseDate = (value, label) => {
    if (!value) return undefined;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new ApiError(400, `Invalid ${label}`);
    return date;
  };
  const nextShippedAt = parseDate(shippedAt, 'shipping date');
  const nextExpectedDeliveryAt = parseDate(expectedDeliveryAt, 'expected delivery date');
  const effectiveShippedAt = nextShippedAt || order.shippingDetails?.shippedAt;
  const effectiveExpectedDeliveryAt = nextExpectedDeliveryAt || order.shippingDetails?.expectedDeliveryAt;
  if (effectiveShippedAt && effectiveExpectedDeliveryAt && effectiveExpectedDeliveryAt < effectiveShippedAt) {
    throw new ApiError(400, 'Expected delivery date cannot be before shipping date');
  }
  order.shippingDetails = {
    courierName: courierName == null ? order.shippingDetails?.courierName : courierName.trim() || undefined,
    trackingNumber: trackingNumber == null ? order.shippingDetails?.trackingNumber : trackingNumber.trim() || undefined,
    trackingUrl: trackingUrl == null ? order.shippingDetails?.trackingUrl : trackingUrl.trim() || undefined,
    shippedAt: nextShippedAt || order.shippingDetails?.shippedAt,
    expectedDeliveryAt: nextExpectedDeliveryAt || order.shippingDetails?.expectedDeliveryAt,
    notes: notes == null ? order.shippingDetails?.notes : notes.trim() || undefined,
  };
  try {
    await order.save();
  } catch (error) {
    if (error.name === 'VersionError') {
      throw new ApiError(409, 'This order was updated by another request. Reload it and try again.');
    }
    throw error;
  }
  const responseOrder = order.toObject();
  delete responseOrder.deliveryOtp;
  success(res, { order: responseOrder }, 'Shipping details updated');
});

const decideReturn = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw new ApiError(404, 'Order not found');
  if (!['approve', 'reject'].includes(req.body.action)) throw new ApiError(400, 'Return action must be approve or reject');
  const nextStatus = req.body.action === 'approve' ? 'RETURN_APPROVED' : 'DELIVERED';
  order.returnDetails = {
    ...(order.returnDetails?.toObject ? order.returnDetails.toObject() : order.returnDetails),
    decidedAt: new Date(),
    note: req.body.note,
  };
  const change = await applyStatusChange(order, {
    nextStatus,
    user: req.user,
    remarks: req.body.note || (req.body.action === 'approve' ? 'Return approved' : 'Return rejected'),
  });
  await notifyOrderStatus(order, change.newStatus);
  const responseOrder = order.toObject();
  delete responseOrder.deliveryOtp;
  success(res, { order: responseOrder }, 'Return updated');
});

const updateRefund = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw new ApiError(404, 'Order not found');
  if (!['REFUND_INITIATED', 'REFUNDED'].includes(req.body.status)) {
    throw new ApiError(400, 'Refund status must be REFUND_INITIATED or REFUNDED');
  }
  const nextStatus = req.body.status;
  if (req.body.transactionId) order.transactionId = req.body.transactionId;
  const change = await applyStatusChange(order, {
    nextStatus,
    user: req.user,
    remarks: req.body.remarks || nextStatus,
  });
  await notifyOrderStatus(order, change.newStatus);
  await notifyAdmins({
    title: 'Refund update',
    body: `${order.orderNumber} is ${nextStatus}`,
    type: 'refund',
    data: { orderId: order._id, status: nextStatus, url: `/admin/orders/${order._id}` },
  });
  const responseOrder = order.toObject();
  delete responseOrder.deliveryOtp;
  success(res, { order: responseOrder }, 'Refund updated');
});

module.exports = {
  stats,
  listOrders,
  exportOrders,
  getOrder,
  acceptOrder,
  rejectOrder,
  updateStatus,
  updateShipping,
  decideReturn,
  updateRefund,
};
