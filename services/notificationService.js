const Notification = require('../models/Notification');
const User = require('../models/User');
const { emitToAdmins, emitToUser } = require('../sockets');
const { sendMail } = require('./mailService');
const { sendWebPush } = require('./webPushService');
const { enqueueAdminNotification } = require('./fcmNotificationService');
const env = require('../config/env');

const notifyUser = async ({ userId, title, body, type, data, sendPush = true }) => {
  const user = await User.findById(userId).select('role');
  if (!user) throw new Error(`Notification recipient ${userId} was not found`);
  const notification = await Notification.create({
    recipientId: userId,
    recipientRole: user.role === 'admin' ? 'admin' : 'user',
    title,
    message: body,
    body,
    type,
    relatedOrderId: data?.orderId,
    data,
  });

  emitToUser(String(userId), 'notification', notification);
  if (sendPush) {
    try {
      await sendWebPush(userId, notification);
    } catch (error) {
      console.error(`Could not dispatch Web Push notification: ${error.message}`);
    }
  }
  return notification;
};

const notifyNewOrder = async (order) => {
  const customer = await User.findById(order.customer).select('name phone').lean();
  const payload = {
    event: 'new-order',
    orderId: order._id,
    orderNumber: order.orderNumber,
    customer: order.address?.name || customer?.name || 'Customer',
    customerPhone: order.address?.phone || customer?.phone || '',
    product: order.items[0]?.name,
    quantity: order.items.reduce((sum, item) => sum + item.quantity, 0),
    totalAmount: order.pricing?.total || 0,
    deliveryAddress: [
      order.address?.line1,
      order.address?.city,
      order.address?.area,
      order.address?.pincode,
      order.address?.landmark,
    ].filter(Boolean).join(', ') || JSON.stringify(order.address || {}),
    payment: order.paymentMethod,
    url: `/admin/orders/${order._id}`,
  };

  const title = 'New Order Received!';
  const body = `${payload.customer} placed ${order.orderNumber} for ${payload.product || 'a product'}`;

  const admins = await User.find({ role: 'admin', isActive: true }).select('_id email');
  let fcmAdminIds = new Set();
  try {
    fcmAdminIds = await enqueueAdminNotification({
      dedupeKey: `new-order:${order._id}`,
      adminIds: admins.map((admin) => admin._id),
      data: {
        event: 'new-order',
        title,
        body,
        orderId: String(order._id),
        orderNumber: String(order.orderNumber),
        customerName: String(payload.customer),
        customerPhone: String(payload.customerPhone),
        productName: String(payload.product || ''),
        quantity: String(payload.quantity),
        totalAmount: String(payload.totalAmount),
        paymentMethod: String(payload.payment || ''),
        deliveryAddress: String(payload.deliveryAddress),
        url: payload.url,
        tag: `order-${order._id}`,
        source: 'firebase',
      },
    });
  } catch (error) {
    console.error(`Could not enqueue FCM notification (${order.orderNumber}): ${error.message}`);
  }
  const adminResults = await Promise.allSettled(
    admins.map((admin) =>
      notifyUser({
        userId: admin._id,
        title,
        body,
        type: 'order',
        data: payload,
        sendPush: !fcmAdminIds.has(String(admin._id)),
      })
    )
  );
  adminResults
    .filter((result) => result.status === 'rejected')
    .forEach((result) => console.error(`Could not save admin order notification: ${result.reason.message}`));

  try {
    await notifyUser({
      userId: order.customer,
      title: 'Order placed successfully',
      body: `${order.orderNumber}: Your order has been received.`,
      type: 'order',
      data: { orderId: order._id, status: order.status, url: `/orders/${order._id}` },
      sendPush: false,
    });
  } catch (error) {
    console.error(`Could not save order confirmation notification (${order.orderNumber}): ${error.message}`);
  }

  emitToAdmins('new-order', { title, body, ...payload, event: 'new-order', playSound: true });

  try {
    await sendMail({
      to: env.adminEmail,
      subject: title,
      html: `<p>${body}</p><p>Order ID: ${order.orderNumber}</p>`,
    });
  } catch (error) {
    console.error(`Could not email new-order alert (${order.orderNumber}): ${error.message}`);
  }
};

const notifyAdmins = async ({ title, body, type, data }) => {
  const admins = await User.find({ role: 'admin', isActive: true }).select('_id');
  const entityId = data?.orderId || data?.productId || data?.ticketId || data?.customerId || 'general';
  let fcmAdminIds = new Set();
  try {
    fcmAdminIds = await enqueueAdminNotification({
      dedupeKey: `admin-event:${type}:${entityId}:${data?.status || title}`,
      adminIds: admins.map((admin) => admin._id),
      data: {
        event: String(type || 'admin-update'),
        title: String(title),
        body: String(body || ''),
        orderId: String(data?.orderId || ''),
        url: String(data?.url || '/admin'),
        tag: `admin-${type}-${entityId}`,
        source: 'firebase',
      },
    });
  } catch (error) {
    console.error(`Could not enqueue admin FCM notification: ${error.message}`);
  }
  await Promise.all(
    admins.map((admin) =>
      notifyUser({
        userId: admin._id,
        title,
        body,
        type,
        data: { ...data, event: String(type || 'admin-update') },
        sendPush: !fcmAdminIds.has(String(admin._id)),
      })
    )
  );
  emitToAdmins('new-order', { title, body, ...data, event: type, playSound: type === 'order' });
};

const CUSTOMER_STATUS_COPY = {
  CONFIRMED: 'Your order is confirmed',
  PROCESSING: 'Your order is being prepared',
  PACKED: 'Your order is packed',
  SHIPPED: 'Your order has been shipped',
  OUT_FOR_DELIVERY: 'Your order is out for delivery',
  DELIVERED: 'Your order was delivered',
  CANCELLED: 'Your order was cancelled',
  REJECTED: 'Your order could not be accepted',
  DELIVERY_FAILED: 'Delivery could not be completed',
  RETURN_APPROVED: 'Your return request was approved',
  RETURNED: 'Your return was received',
  REFUND_INITIATED: 'Your refund has been initiated',
  REFUNDED: 'Your refund is complete',
};

const notifyOrderStatus = async (order, status) => {
  const title = CUSTOMER_STATUS_COPY[status];
  if (!title) return;
  await notifyUser({
    userId: order.customer,
    title,
    body: `${order.orderNumber}: ${title}`,
    type: 'order',
    data: { orderId: order._id, status, url: `/orders/${order._id}` },
  });
};

const notifyLowStock = async (product, remainingStock) => {
  await notifyAdmins({
    title: 'Low product stock',
    body: `${product.name} has only ${remainingStock} left in stock.`,
    type: 'low-stock',
    data: { productId: product._id, stock: remainingStock, url: '/admin/products' },
  });
};

module.exports = { notifyUser, notifyNewOrder, notifyAdmins, notifyOrderStatus, notifyLowStock };
