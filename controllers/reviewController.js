const Review = require('../models/Review');
const Order = require('../models/Order');
const Shop = require('../models/Shop');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/response');
const { recalcRatings } = require('../services/ratingService');

const createReview = asyncHandler(async (req, res) => {
  const { orderId, productId, rating, comment, images } = req.body;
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

  const review = await Review.findOneAndUpdate(
    { order: order._id, product: productId, customer: req.user._id },
    {
      $set: {
        shop: order.shop,
        rating: overallRating,
        qualityRating,
        sellerRating,
        deliveryRating,
        comment,
        images: images || [],
        verifiedPurchase: true,
      },
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  );

  await recalcRatings(review.product, review.shop);
  success(res, { review }, 'Review saved');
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

module.exports = { createReview, listReviews, replyReview };
