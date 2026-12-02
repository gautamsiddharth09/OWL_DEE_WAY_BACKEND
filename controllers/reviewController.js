const mongoose = require('mongoose');
const Review = require('../models/Review');
const Order = require('../models/Order');
const Shop = require('../models/Shop');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/response');
const { recalcRatings } = require('../services/ratingService');
const { uploadReviewImage } = require('../services/cloudinaryService');

const createReview = asyncHandler(async (req, res) => {
  const { orderId, productId, rating, comment } = req.body;
  const cleanComment = String(comment || '').trim();
  if (cleanComment.length > 1000) throw new ApiError(400, 'Review must be 1000 characters or fewer');
  const legacyRating = Number(rating);
  const qualityRating = Number(req.body.qualityRating ?? legacyRating);
  const sellerRating = Number(req.body.sellerRating ?? legacyRating);
  const deliveryRating = Number(req.body.deliveryRating ?? legacyRating);
  const serviceRatings = [qualityRating, sellerRating, deliveryRating];
  if (serviceRatings.some((value) => !Number.isInteger(value) || value < 1 || value > 5)) {
    throw new ApiError(400, 'Rate product quality, seller service, and delivery from 1 to 5 stars');
  }
  const overallRating = Number((serviceRatings.reduce((sum, value) => sum + value, 0) / serviceRatings.length).toFixed(1));

  const order = await Order.findOne({ _id: orderId, customer: req.user._id, status: 'delivered' });
  if (!order) throw new ApiError(400, 'Only delivered orders can be reviewed');

  const hasProduct = order.items.some((item) => String(item.product) === productId);
  if (!hasProduct) throw new ApiError(400, 'This product was not part of the order');

  let retainedImages = [];
  if (req.body.existingImages) {
    try {
      retainedImages = JSON.parse(req.body.existingImages);
    } catch {
      throw new ApiError(400, 'Review images are invalid');
    }
    if (!Array.isArray(retainedImages)) throw new ApiError(400, 'Review images are invalid');
  }

  const existingReview = await Review.findOne({
    order: order._id,
    product: productId,
    customer: req.user._id,
  });
  if (retainedImages.some((image) => !existingReview?.images?.includes(image))) {
    throw new ApiError(400, 'You can only keep images from your existing review');
  }

  if (retainedImages.length + (req.files?.length || 0) > 5) {
    throw new ApiError(400, 'A review can include up to 5 photos');
  }
  const newImages = req.files?.length
    ? await Promise.all(req.files.map(uploadReviewImage))
    : [];

  const review = await Review.findOneAndUpdate(
    { order: order._id, product: productId, customer: req.user._id },
    {
      $set: {
        shop: order.shop,
        rating: overallRating,
        qualityRating,
        sellerRating,
        deliveryRating,
        comment: cleanComment,
        images: [...retainedImages, ...newImages],
        verifiedPurchase: true,
      },
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  );

  await recalcRatings(review.product, review.shop);
  success(res, { review }, 'Review saved');
});

const orderReviews = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.orderId)) {
    throw new ApiError(400, 'Invalid order ID');
  }
  const order = await Order.findOne({ _id: req.params.orderId, customer: req.user._id }).select('_id');
  if (!order) throw new ApiError(404, 'Order not found');

  const items = await Review.find({ order: order._id, customer: req.user._id })
    .select('product rating qualityRating sellerRating deliveryRating comment images verifiedPurchase updatedAt');
  success(res, { items });
});

const listReviews = asyncHandler(async (req, res) => {
  const filter = { isVisible: true };
  if (req.query.product) filter.product = req.query.product;
  if (req.query.shop) filter.shop = req.query.shop;
  const items = await Review.find(filter).populate('customer', 'name').sort({ createdAt: -1 }).limit(20);
  success(res, { items });
});

const replyReview = asyncHandler(async (req, res) => {
  const review = await Review.findById(req.params.id);
  if (!review) throw new ApiError(404, 'Review not found');
  if (req.user.role !== 'admin') {
    const shop = await Shop.findOne({ _id: review.shop, owner: req.user._id });
    if (!shop) throw new ApiError(403, 'Not allowed');
  }
  if (!req.body.text?.trim()) throw new ApiError(400, 'Reply text is required');
  review.sellerReply = { text: req.body.text, at: new Date() };
  await review.save();
  success(res, { review }, 'Reply added');
});

module.exports = { createReview, orderReviews, listReviews, replyReview };
