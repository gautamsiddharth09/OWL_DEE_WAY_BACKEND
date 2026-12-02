const Product = require('../models/Product');
const Shop = require('../models/Shop');
const Order = require('../models/Order');
const Review = require('../models/Review');
const CustomRequest = require('../models/CustomRequest');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/response');

const getMyShop = asyncHandler(async (req, res) => {
  const shop = await Shop.findOne({ owner: req.user._id });
  if (!shop) throw new ApiError(404, 'Shop profile not found');
  success(res, { shop });
});

const updateShop = asyncHandler(async (req, res) => {
  const shop = await Shop.findOne({ owner: req.user._id });
  if (!shop) throw new ApiError(404, 'Shop profile not found');
  const allowed = [
    'name',
    'description',
    'phone',
    'logo',
    'coverImage',
    'deliveryRadiusKm',
    'deliveryFee',
    'minOrderAmount',
    'deliveryOptions',
    'openingHours',
    'address',
  ];
  allowed.forEach((key) => {
    if (req.body[key] !== undefined) shop[key] = req.body[key];
  });
  await shop.save();
  success(res, { shop }, 'Shop updated');
});

const listProducts = asyncHandler(async (req, res) => {
  const shop = await Shop.findOne({ owner: req.user._id });
  const items = await Product.find({ shop: shop._id }).sort({ createdAt: -1 });
  success(res, { items });
});

const upsertProduct = asyncHandler(async (req, res) => {
  const shop = await Shop.findOne({ owner: req.user._id });
  if (!shop) throw new ApiError(404, 'Shop not found');

  const payload = {
    ...req.body,
    shop: shop._id,
    seller: req.user._id,
    category: shop.category,
    isApproved: shop.isVerified,
  };

  let product;
  if (req.params.id) {
    product = await Product.findOneAndUpdate(
      { _id: req.params.id, seller: req.user._id },
      payload,
      { new: true }
    );
    if (!product) throw new ApiError(404, 'Product not found');
  } else {
    product = await Product.create(payload);
  }

  success(res, { product }, req.params.id ? 'Product updated' : 'Product added', req.params.id ? 200 : 201);
});

const sellerOrders = asyncHandler(async (req, res) => {
  const items = await Order.find({ seller: req.user._id })
    .select('-deliveryOtp')
    .populate('customer', 'name phone')
    .sort({ createdAt: -1 });
  success(res, { items });
});

const sellerReviews = asyncHandler(async (req, res) => {
  const shop = await Shop.findOne({ owner: req.user._id });
  const items = await Review.find({ shop: shop._id }).populate('customer', 'name').populate('product', 'name');
  success(res, { items });
});

const sellerStats = asyncHandler(async (req, res) => {
  const orders = await Order.find({ seller: req.user._id });
  const delivered = orders.filter((order) => order.status === 'delivered');
  const sales = delivered.reduce((sum, order) => sum + order.pricing.total, 0);
  success(res, {
    totalOrders: orders.length,
    delivered: delivered.length,
    cancelled: orders.filter((order) => order.status === 'cancelled').length,
    sales,
  });
});

const quoteRequest = asyncHandler(async (req, res) => {
  const shop = await Shop.findOne({ owner: req.user._id });
  const request = await CustomRequest.findById(req.params.id);
  if (!request) throw new ApiError(404, 'Request not found');
  request.quotes.push({
    seller: req.user._id,
    shop: shop._id,
    price: req.body.price,
    note: req.body.note,
  });
  request.status = 'quoted';
  await request.save();
  success(res, { request }, 'Quote sent');
});

const openRequests = asyncHandler(async (req, res) => {
  const shop = await Shop.findOne({ owner: req.user._id });
  const items = await CustomRequest.find({
    category: shop.category,
    status: { $in: ['open', 'quoted'] },
  }).populate('customer', 'name phone');
  success(res, { items });
});

module.exports = {
  getMyShop,
  updateShop,
  listProducts,
  upsertProduct,
  sellerOrders,
  sellerReviews,
  sellerStats,
  quoteRequest,
  openRequests,
};
