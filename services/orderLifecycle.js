const OrderActivity = require('../models/OrderActivity');
const Order = require('../models/Order');
const Product = require('../models/Product');
const ApiError = require('../utils/ApiError');

const ORDER_STATUSES = [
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
];

const TRANSITIONS = {
  NEW_ORDER: ['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED'],
  PENDING: ['CONFIRMED', 'REJECTED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['PACKED', 'CANCELLED'],
  PACKED: ['SHIPPED', 'OUT_FOR_DELIVERY', 'CANCELLED'],
  SHIPPED: ['OUT_FOR_DELIVERY', 'DELIVERY_FAILED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'DELIVERY_FAILED'],
  DELIVERED: ['RETURN_REQUESTED'],
  DELIVERY_FAILED: ['OUT_FOR_DELIVERY', 'CANCELLED'],
  RETURN_REQUESTED: ['RETURN_APPROVED', 'DELIVERED'],
  RETURN_APPROVED: ['RETURNED'],
  RETURNED: ['REFUND_INITIATED'],
  REFUND_INITIATED: ['REFUNDED'],
  REJECTED: [],
  CANCELLED: [],
  REFUNDED: [],
};

const LEGACY_TO_OMS = {
  received: 'NEW_ORDER',
  seller_notified: 'NEW_ORDER',
  accepted: 'CONFIRMED',
  preparing: 'PROCESSING',
  ready: 'PACKED',
  out_for_delivery: 'OUT_FOR_DELIVERY',
  delivered: 'DELIVERED',
  cancelled: 'CANCELLED',
};

const OMS_TO_LEGACY = {
  NEW_ORDER: 'seller_notified',
  PENDING: 'seller_notified',
  CONFIRMED: 'accepted',
  PROCESSING: 'preparing',
  PACKED: 'ready',
  SHIPPED: 'ready',
  OUT_FOR_DELIVERY: 'out_for_delivery',
  DELIVERED: 'delivered',
  REJECTED: 'cancelled',
  CANCELLED: 'cancelled',
  DELIVERY_FAILED: 'out_for_delivery',
  RETURN_REQUESTED: 'delivered',
  RETURN_APPROVED: 'delivered',
  RETURNED: 'delivered',
  REFUND_INITIATED: 'delivered',
  REFUNDED: 'delivered',
};

const CUSTOMER_CANCEL = ['NEW_ORDER', 'PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED'];

const resolveOrderStatus = (order) => {
  if (order.orderStatus && ORDER_STATUSES.includes(order.orderStatus)) return order.orderStatus;
  return LEGACY_TO_OMS[order.status] || 'NEW_ORDER';
};

const normalizeTargetStatus = (status) => LEGACY_TO_OMS[status] || status;

const canTransition = (from, to) => (TRANSITIONS[from] || []).includes(to);

const restoreStock = async (order) => {
  if (!order.inventoryHeld) return;
  const claim = await Order.updateOne(
    { _id: order._id, inventoryHeld: true },
    { $set: { inventoryHeld: false } }
  );
  if (!claim.modifiedCount) {
    order.inventoryHeld = false;
    return;
  }
  const restored = [];
  try {
    for (const item of order.items) {
      if (!item.product) continue;
      await Product.findByIdAndUpdate(item.product, { $inc: { stock: item.quantity } });
      restored.push(item);
    }
  } catch (error) {
    await Promise.all(
      restored.map((item) => Product.findByIdAndUpdate(item.product, { $inc: { stock: -item.quantity } }))
    );
    await Order.updateOne(
      { _id: order._id, inventoryHeld: false },
      { $set: { inventoryHeld: true } }
    );
    throw error;
  }
  order.inventoryHeld = false;
};

const applyStatusChange = async (order, { nextStatus, user, remarks }) => {
  const current = resolveOrderStatus(order);
  const target = normalizeTargetStatus(nextStatus);

  if (!ORDER_STATUSES.includes(target)) {
    const error = new Error('Invalid order status');
    error.statusCode = 400;
    throw error;
  }

  if (current === target) {
    const error = new Error('Order is already in this status');
    error.statusCode = 400;
    throw error;
  }

  if (!canTransition(current, target)) {
    const error = new Error(`Cannot move an order from ${current} to ${target}`);
    error.statusCode = 400;
    throw error;
  }

  const shouldRestoreStock = ['CANCELLED', 'REJECTED', 'RETURNED'].includes(target);

  if (target === 'DELIVERED' && order.paymentMethod === 'cod') {
    order.paymentStatus = 'paid';
  }

  if (target === 'REFUNDED') {
    order.paymentStatus = 'refunded';
  }

  if (target === 'REFUND_INITIATED' && order.paymentStatus === 'pending') {
    order.paymentStatus = 'pending';
  }

  order.orderStatus = target;
  order.status = OMS_TO_LEGACY[target];
  order.timeline.push({
    status: order.status,
    note: remarks || `Status changed to ${target}`,
    at: new Date(),
  });

  try {
    await order.save();
  } catch (error) {
    if (error.name === 'VersionError') {
      throw new ApiError(409, 'This order was updated by another request. Reload it and try again.');
    }
    throw error;
  }
  if (shouldRestoreStock) await restoreStock(order);

  await OrderActivity.create({
    order: order._id,
    previousStatus: current,
    newStatus: target,
    updatedBy: user?._id,
    actorRole: user?.role || 'system',
    remarks: remarks || '',
  });

  return { previousStatus: current, newStatus: target };
};

module.exports = {
  ORDER_STATUSES,
  TRANSITIONS,
  CUSTOMER_CANCEL,
  LEGACY_TO_OMS,
  OMS_TO_LEGACY,
  resolveOrderStatus,
  normalizeTargetStatus,
  canTransition,
  applyStatusChange,
};
