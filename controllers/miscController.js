const CustomRequest = require('../models/CustomRequest');
const Notification = require('../models/Notification');
const Review = require('../models/Review');
const User = require('../models/User');
const Shop = require('../models/Shop');
const Coupon = require('../models/Coupon');
const SupportTicket = require('../models/SupportTicket');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/response');
const ApiError = require('../utils/ApiError');
const { notifyUser } = require('../services/notificationService');

const createRequest = asyncHandler(async (req, res) => {
  const request = await CustomRequest.create({
    ...req.body,
    customer: req.user._id,
    phone: req.body.phone || req.user.phone,
  });

  const admins = await User.find({ role: 'admin' });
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

  const shops = await Shop.find({
    category: request.category,
    isActive: true,
    isVerified: true,
  }).select('owner');
  await Promise.all(
    shops.map((shop) =>
      notifyUser({
        userId: shop.owner,
        title: 'New custom request',
        body: `${req.user.name}: ${request.title}`,
        type: 'enquiry',
        data: { requestId: request._id, url: '/seller/requests' },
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
  const items = await Notification.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(40);
  success(res, { items, unread: items.filter((item) => !item.isRead).length });
});

const markRead = asyncHandler(async (req, res) => {
  await Notification.updateMany({ user: req.user._id, isRead: false }, { isRead: true });
  success(res, {}, 'Notifications marked read');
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
    .limit(8);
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
  const { subject, message, category } = req.body;
  if (!subject?.trim() || !message?.trim()) throw new ApiError(400, 'Subject and message are required');
  const ticket = await SupportTicket.create({ user: req.user._id, subject, message, category });
  success(res, { ticket }, 'Support request submitted', 201);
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
  markRead,
  toggleWishlist,
  getWishlist,
  publicReviews,
  validateCoupon,
  createSupportTicket,
  mySupportTickets,
  referralInfo,
};
