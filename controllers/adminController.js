const Shop = require('../models/Shop');
const Product = require('../models/Product');
const Order = require('../models/Order');
const User = require('../models/User');
const Review = require('../models/Review');
const CategorySetting = require('../models/CategorySetting');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/response');
const ApiError = require('../utils/ApiError');
const { uploadProductImage } = require('../services/cloudinaryService');

const categoryProductFields = {
  food: ['foodType', 'weightQuantity', 'flavour'],
  gadgets: ['brand', 'modelNumber', 'color', 'warranty', 'ramStorage', 'keySpecifications'],
  interior: ['material', 'color', 'dimensions', 'weight', 'finish', 'roomType'],
};

const dashboard = asyncHandler(async (req, res) => {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const [orders, users, shops, products] = await Promise.all([
    Order.find().select('-deliveryOtp'),
    User.countDocuments({ role: 'customer' }),
    Shop.countDocuments({ isVerified: true, isActive: true }),
    Product.countDocuments({ isApproved: true }),
  ]);

  const delivered = orders.filter((order) => order.status === 'delivered');
  const cancelled = orders.filter((order) => order.status === 'cancelled');
  const dailySales = delivered
    .filter((order) => order.createdAt >= startOfDay)
    .reduce((sum, order) => sum + order.pricing.total, 0);
  const monthlyRevenue = delivered
    .filter((order) => order.createdAt >= startOfMonth)
    .reduce((sum, order) => sum + order.pricing.total, 0);
  const totalRevenue = delivered.reduce((sum, order) => sum + order.pricing.total, 0);

  const categoryCount = { food: 0, gadgets: 0, interior: 0 };
  orders.forEach((order) => {
    order.items.forEach(() => {});
  });
  const shopsByCat = await Shop.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]);

  success(res, {
    totalOrders: orders.length,
    dailySales,
    totalRevenue,
    monthlyRevenue,
    activeCustomers: users,
    activeVendors: shops,
    products,
    cancelledOrders: cancelled.length,
    conversionHint: users ? Number(((orders.length / users) * 100).toFixed(1)) : 0,
    shopsByCat,
    recentOrders: await Order.find().select('-deliveryOtp').populate('customer', 'name').populate('shop', 'name').sort({ createdAt: -1 }).limit(8),
  });
});

const listOrders = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  const items = await Order.find(filter)
    .select('-deliveryOtp')
    .populate('customer', 'name phone')
    .populate('shop', 'name category')
    .populate('seller', 'name phone')
    .sort({ createdAt: -1 });
  success(res, { items });
});

const listProducts = asyncHandler(async (req, res) => {
  const items = await Product.find().populate('shop', 'name category owner').sort({ createdAt: -1 });
  success(res, { items });
});

const uploadProductImages = asyncHandler(async (req, res) => {
  if (!req.files?.length) throw new ApiError(400, 'Choose at least one product image');
  const uploaded = await Promise.all(req.files.map(uploadProductImage));
  success(res, { images: uploaded }, 'Images uploaded to Cloudinary', 201);
});

const buildProductPayload = (body, shop) => {
  const name = String(body.name || '').trim();
  const price = Number(body.price);
  const stock = Number(body.stock);
  const mrp = body.mrp === '' || body.mrp == null ? undefined : Number(body.mrp);
  const images = Array.isArray(body.images) ? body.images.filter((image) => typeof image === 'string' && image.trim()) : [];
  if (body.category && body.category !== shop.category) {
    throw new ApiError(400, 'Product category must match the selected shop');
  }
  const attributes = {};
  const categoryFields = categoryProductFields[shop.category] || [];
  for (const field of categoryFields) {
    const value = body.attributes?.[field];
    if (value == null || String(value).trim() === '') continue;
    if (!['string', 'number'].includes(typeof value)) {
      throw new ApiError(400, `Invalid value for product attribute: ${field}`);
    }
    if (field === 'foodType' && !['veg', 'non-veg'].includes(value)) {
      throw new ApiError(400, 'Food type must be Veg or Non-Veg');
    }
    attributes[field] = String(value).trim();
  }

  if (!name) throw new ApiError(400, 'Product name is required');
  if (!Number.isFinite(price) || price < 0) throw new ApiError(400, 'Enter a valid product price');
  if (!Number.isInteger(stock) || stock < 0) throw new ApiError(400, 'Stock must be a non-negative whole number');
  if (mrp !== undefined && (!Number.isFinite(mrp) || mrp < price)) {
    throw new ApiError(400, 'MRP must be equal to or greater than the selling price');
  }
  if (!images.length) throw new ApiError(400, 'Upload at least one product image');

  return {
    shop: shop._id,
    seller: shop.owner,
    name,
    description: String(body.description || '').trim(),
    category: shop.category,
    subcategory: String(body.subcategory || '').trim(),
    sku: String(body.sku || '').trim(),
    images,
    price,
    mrp,
    stock,
    unit: String(body.unit || 'piece').trim(),
    attributes,
    customizable: Boolean(body.customizable),
    deliveryAvailable: body.deliveryAvailable !== false,
    isFeatured: Boolean(body.isFeatured),
    isActive: body.isActive !== false,
    isApproved: true,
  };
};

const createProduct = asyncHandler(async (req, res) => {
  const category = req.body.category;
  if (!['food', 'gadgets', 'interior'].includes(category)) {
    throw new ApiError(400, 'Choose a valid product category');
  }
  const shop = await Shop.findOne({ category, isActive: true, isVerified: true, isSuspended: false }).sort({ createdAt: 1 });
  if (!shop) throw new ApiError(400, 'No catalog shop is available for this category');
  const product = await Product.create(buildProductPayload(req.body, shop));
  success(res, { product }, 'Product created', 201);
});

const updateProduct = asyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) throw new ApiError(404, 'Product not found');
  const category = req.body.category || product.category;
  if (!['food', 'gadgets', 'interior'].includes(category)) {
    throw new ApiError(400, 'Choose a valid product category');
  }
  const shop = await Shop.findOne({ category, isActive: true, isVerified: true, isSuspended: false }).sort({ createdAt: 1 });
  if (!shop) throw new ApiError(400, 'No catalog shop is available for this category');
  Object.assign(product, buildProductPayload({ ...product.toObject(), ...req.body }, shop));
  await product.save();
  success(res, { product }, 'Product updated');
});

const deleteProduct = asyncHandler(async (req, res) => {
  const product = await Product.findByIdAndDelete(req.params.id);
  if (!product) throw new ApiError(404, 'Product not found');
  success(res, { id: product._id }, 'Product deleted');
});

const moderateProduct = asyncHandler(async (req, res) => {
  const product = await Product.findByIdAndUpdate(
    req.params.id,
    { isApproved: req.body.isApproved, isActive: req.body.isActive ?? true },
    { new: true }
  );
  if (!product) throw new ApiError(404, 'Product not found');
  success(res, { product }, 'Product updated');
});

const moderateReview = asyncHandler(async (req, res) => {
  const review = await Review.findByIdAndUpdate(req.params.id, { isVisible: req.body.isVisible }, { new: true });
  success(res, { review }, 'Review updated');
});

const updateCommission = asyncHandler(async (req, res) => {
  const setting = await CategorySetting.findOneAndUpdate(
    { key: req.body.key },
    { commissionPercent: req.body.commissionPercent, name: req.body.name },
    { upsert: true, new: true }
  );
  success(res, { setting }, 'Commission updated');
});

const listUsers = asyncHandler(async (req, res) => {
  const items = await User.find().select('-passwordHash').sort({ createdAt: -1 });
  success(res, { items });
});

module.exports = {
  dashboard,
  listOrders,
  listProducts,
  uploadProductImages,
  createProduct,
  updateProduct,
  deleteProduct,
  moderateProduct,
  moderateReview,
  updateCommission,
  listUsers,
};
