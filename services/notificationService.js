const Notification = require('../models/Notification');
const User = require('../models/User');
const { emitToAdmins, emitToUser } = require('../sockets');
const { sendMail } = require('./mailService');
const { sendWebPush } = require('./webPushService');
const { enqueueAdminNotification } = require('./fcmNotificationService');
const env = require('../config/env');

const notifyUser = async ({ userId, title, body, type, data, sendPush = true }) => {
  const notification = await Notification.create({
    user: userId,
    title,
    body,
    type,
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
  await Promise.all(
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

  emitToAdmins('new-order', { title, body, ...payload, event: 'new-order', playSound: true });

  await notifyUser({
    userId: order.seller,
    title,
    body,
    type: 'order',
    data: { ...payload, url: '/seller/orders' },
  });

  await sendMail({
    to: env.adminEmail,
    subject: title,
    html: `<p>${body}</p><p>Order ID: ${order.orderNumber}</p>`,
  });
};

const notifyAdmins = async ({ title, body, type, data }) => {
  const admins = await User.find({ role: 'admin', isActive: true }).select('_id');
  let fcmAdminIds = new Set();
  try {
    fcmAdminIds = await enqueueAdminNotification({
      dedupeKey: `admin-event:${type}:${data?.orderId || 'general'}:${data?.status || title}`,
      adminIds: admins.map((admin) => admin._id),
      data: {
        event: String(type || 'admin-update'),
        title: String(title),
        body: String(body || ''),
        orderId: String(data?.orderId || ''),
        url: String(data?.url || '/admin'),
        tag: data?.orderId ? `order-${data.orderId}` : `admin-${type}`,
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

module.exports = { notifyUser, notifyNewOrder, notifyAdmins, notifyOrderStatus };
