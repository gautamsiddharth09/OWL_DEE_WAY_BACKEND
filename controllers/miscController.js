const CustomRequest = require('../models/CustomRequest');
const Notification = require('../models/Notification');
const Review = require('../models/Review');
const User = require('../models/User');
const Coupon = require('../models/Coupon');
const SupportTicket = require('../models/SupportTicket');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/response');
const ApiError = require('../utils/ApiError');
const { notifyUser, notifyAdmins } = require('../services/notificationService');
const env = require('../config/env');
const { sendMail, isMailConfigured } = require('../services/mailService');

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
})[character]);

const createRequest = asyncHandler(async (req, res) => {
  const request = await CustomRequest.create({
    ...req.body,
    customer: req.user._id,
    phone: req.body.phone || req.user.phone,
  });

  const admins = await User.find({ role: 'admin', isActive: true });
  await Promise.all(
    admins.map((admin) =>
      notifyUser({
        userId: admin._id,
        title: 'New custom request',
        body: `${req.user.name}: ${request.title}`,
        type: 'enquiry',
        data: { requestId: request._id, url: '/admin' },
      })
    )
  );

  success(res, { request }, 'Request submitted', 201);
});

const myRequests = asyncHandler(async (req, res) => {
  const items = await CustomRequest.find({ customer: req.user._id }).populate('quotes.shop', 'name');
  success(res, { items });
});

const myNotifications = asyncHandler(async (req, res) => {
  const filter = {
    $or: [{ recipientId: req.user._id }, { user: req.user._id }],
  };
  const items = await Notification.find(filter).sort({ createdAt: -1 }).limit(100);
  const unread = await Notification.countDocuments({ ...filter, isRead: false });
  success(res, { items, unread });
});

const unreadNotificationCount = asyncHandler(async (req, res) => {
  const unread = await Notification.countDocuments({
    isRead: false,
    $or: [{ recipientId: req.user._id }, { user: req.user._id }],
  });
  success(res, { unread });
});

const markNotificationRead = asyncHandler(async (req, res) => {
  const notification = await Notification.findOneAndUpdate(
    {
      _id: req.params.id,
      $or: [{ recipientId: req.user._id }, { user: req.user._id }],
    },
    { $set: { isRead: true } },
    { new: true }
  );
  if (!notification) throw new ApiError(404, 'Notification not found');
  success(res, { notification }, 'Notification marked read');
});

const markAllNotificationsRead = asyncHandler(async (req, res) => {
  await Notification.updateMany(
    { $or: [{ recipientId: req.user._id }, { user: req.user._id }], isRead: false },
    { $set: { isRead: true } }
  );
  success(res, {}, 'Notifications marked read');
});

const deleteNotification = asyncHandler(async (req, res) => {
  const notification = await Notification.findOneAndDelete({
    _id: req.params.id,
    $or: [{ recipientId: req.user._id }, { user: req.user._id }],
  });
  if (!notification) throw new ApiError(404, 'Notification not found');
  success(res, {}, 'Notification deleted');
});

const toggleWishlist = asyncHandler(async (req, res) => {
  const productId = req.body.productId;
  const exists = req.user.wishlist.some((id) => String(id) === productId);
  if (exists) {
    req.user.wishlist = req.user.wishlist.filter((id) => String(id) !== productId);
  } else {
    req.user.wishlist.push(productId);
  }
  await req.user.save();
  success(res, { wishlist: req.user.wishlist, saved: !exists });
});

const getWishlist = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).populate({
    path: 'wishlist',
    populate: { path: 'shop', select: 'name' },
  });
  success(res, { items: user.wishlist });
});

const publicReviews = asyncHandler(async (req, res) => {
  const items = await Review.find({ isVisible: true })
    .populate('customer', 'name')
    .populate('product', 'name')
    .sort({ createdAt: -1 })
    .limit(20);
  success(res, { items });
});

const validateCoupon = asyncHandler(async (req, res) => {
  const coupon = await Coupon.findOne({
    code: String(req.query.code || '').toUpperCase(),
    isActive: true,
  });
  if (!coupon) throw new ApiError(404, 'Coupon not found');
  if (coupon.expiresAt && coupon.expiresAt < new Date()) throw new ApiError(400, 'Coupon has expired');
  success(res, { coupon });
});

const createSupportTicket = asyncHandler(async (req, res) => {
  const { subject, message, category, email } = req.body;
  const allowedCategories = ['order', 'payment', 'seller', 'delivery', 'account', 'other'];
  const cleanSubject = String(subject || '').trim();
  const cleanMessage = String(message || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();

  if (!cleanSubject || !cleanMessage || !cleanEmail) {
    throw new ApiError(400, 'Email, subject, and message are required');
  }
  if (cleanSubject.length > 120 || cleanMessage.length > 5000) {
    throw new ApiError(400, 'Subject must be at most 120 characters and message at most 5000 characters');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254) {
    throw new ApiError(400, 'Enter a valid email address');
  }
  if (!allowedCategories.includes(category)) throw new ApiError(400, 'Choose a valid support category');
  if (!isMailConfigured()) {
    throw new ApiError(503, 'Support email is not configured. Please contact us by phone or email instead.');
  }

  const safeSubject = escapeHtml(cleanSubject);
  const safeMessage = escapeHtml(cleanMessage).replace(/\r?\n/g, '<br>');
  await sendMail({
    to: env.supportEmail,
    replyTo: cleanEmail,
    subject: `Customer support request - ${category}`,
    html: [
      `<h2>New customer support request: ${safeSubject}</h2>`,
      `<p><strong>From:</strong> ${escapeHtml(req.user.name || 'Customer')}</p>`,
      `<p><strong>Email:</strong> ${escapeHtml(cleanEmail)}</p>`,
      `<p><strong>Phone:</strong> ${escapeHtml(req.user.phone || 'Not provided')}</p>`,
      `<p><strong>Category:</strong> ${escapeHtml(category)}</p>`,
      `<p>${safeMessage}</p>`,
    ].join(''),
  });

  const ticket = await SupportTicket.create({
    user: req.user._id,
    email: cleanEmail,
    subject: cleanSubject,
    message: cleanMessage,
    category,
  });
  try {
    await notifyAdmins({
      title: 'New customer support request',
      body: `${req.user.name || cleanEmail}: ${cleanSubject}`,
      type: 'support',
      data: { ticketId: ticket._id, url: '/admin/support' },
    });
  } catch (error) {
    console.error(`Could not save support notification (${ticket._id}): ${error.message}`);
  }
  success(res, { ticket }, 'Your support request was emailed to our team.', 201);
});

const mySupportTickets = asyncHandler(async (req, res) => {
  const items = await SupportTicket.find({ user: req.user._id }).sort({ createdAt: -1 });
  success(res, { items });
});

const referralInfo = asyncHandler(async (req, res) => {
  let code = req.user.referralCode;
  if (!code) {
    code = `ODW${String(req.user._id).slice(-6).toUpperCase()}`;
    await User.updateOne({ _id: req.user._id }, { referralCode: code });
  }
  success(res, { code, rewardPoints: req.user.rewardPoints || 0 });
});

module.exports = {
  createRequest,
  myRequests,
  myNotifications,
  unreadNotificationCount,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification,
  toggleWishlist,
  getWishlist,
  publicReviews,
  validateCoupon,
  createSupportTicket,
  mySupportTickets,
  referralInfo,
};
