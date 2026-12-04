const Product = require('../models/Product');
const Shop = require('../models/Shop');
const HeroSettings = require('../models/HeroSettings');
const Review = require('../models/Review');
const User = require('../models/User');
const { getDistanceKm } = require('../utils/haversine');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/response');
const defaultHeroImages = require('../utils/heroImages');
const ApiError = require('../utils/ApiError');

const getUserPoint = (lat, lng) => {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (lat === undefined || lng === undefined || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null;
  }
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { lat: latitude, lng: longitude };
};

const withDistance = (product, userPoint) => {
  const obj = product.toObject ? product.toObject() : product;
  const shop = obj.shop;
  if (shop?.location?.coordinates && userPoint) {
    obj.distanceKm = getDistanceKm(userPoint, {
      lng: shop.location.coordinates[0],
      lat: shop.location.coordinates[1],
    });
  }
  return obj;
};

const listProducts = asyncHandler(async (req, res) => {
  const {
    q,
    category,
    subcategory,
    shop,
    minPrice,
    maxPrice,
    minRating,
    sort = 'popular',
    page = 1,
    limit = 24,
    lat,
    lng,
    maxDistance,
    featured,
  } = req.query;

  if (q !== undefined && (typeof q !== 'string' || q.length > 100)) {
    throw new ApiError(400, 'Search query must be 100 characters or fewer');
  }
  const searchTerm = typeof q === 'string' ? q.trim() : '';

  const pageNumber = Number(page);
  const requestedLimit = Number(limit);
  if (!Number.isSafeInteger(pageNumber) || pageNumber < 1) {
    throw new ApiError(400, 'Page must be a positive whole number');
  }
  if (!Number.isSafeInteger(requestedLimit) || requestedLimit < 1) {
    throw new ApiError(400, 'Limit must be a positive whole number');
  }
  const pageSize = Math.min(requestedLimit, 100);
  const skip = (pageNumber - 1) * pageSize;
  if (!Number.isSafeInteger(skip)) throw new ApiError(400, 'Page is too large');

  const filter = { isActive: true, isApproved: true };
  if (category) filter.category = category;
  if (subcategory) filter.subcategory = subcategory;
  if (shop) filter.shop = shop;
  if (featured === 'true') filter.isFeatured = true;
  if (minPrice || maxPrice) {
    filter.price = {};
    if (minPrice) filter.price.$gte = Number(minPrice);
    if (maxPrice) filter.price.$lte = Number(maxPrice);
  }
  if (minRating) filter.rating = { $gte: Number(minRating) };
  let searchClauses = [];
  if (searchTerm) {
    const searchableFields = ['name', 'description', 'tags', 'subcategory'];
    const searchTerms = searchTerm
      .split(/\s+/)
      .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    searchClauses = searchTerms.map((term) => ({
      $or: searchableFields.map((field) => ({
        [field]: { $regex: term, $options: 'i' },
      })),
    }));
    filter.$and = searchClauses;
  }

  const sortMap = {
    popular: { rating: -1, reviewCount: -1 },
    newest: { createdAt: -1 },
    price_asc: { price: 1 },
    price_desc: { price: -1 },
  };

  const loadPage = (queryFilter) => Promise.all([
    Product.find(queryFilter)
      .populate('shop', 'name slug category location address rating deliveryRadiusKm deliveryFee isVerified')
      .sort(sortMap[sort] || sortMap.popular)
      .skip(skip)
      .limit(pageSize),
    Product.countDocuments(queryFilter),
  ]);
  let [items, total] = await loadPage(filter);
  let searchMode = 'all-words';

  if (searchClauses.length > 1 && total === 0) {
    const relaxedFilter = { ...filter, $or: searchClauses.flatMap((clause) => clause.$or) };
    delete relaxedFilter.$and;
    [items, total] = await loadPage(relaxedFilter);
    searchMode = 'some-words';
  }

  const userPoint = getUserPoint(lat, lng);
  let data = items.map((item) => withDistance(item, userPoint));

  if (userPoint && maxDistance) {
    data = data.filter((item) => item.distanceKm == null || item.distanceKm <= Number(maxDistance));
  }

  success(res, {
    items: data,
    total,
    page: pageNumber,
    pages: Math.ceil(total / pageSize),
    searchMode,
  });
});

const getProduct = asyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.id).populate(
    'shop',
    'name slug category location address rating reviewCount deliveryRadiusKm deliveryFee isVerified openingHours phone'
  );
  if (!product) throw new ApiError(404, 'Product not found');

  const reviews = await Review.find({ product: product._id, isVisible: true })
    .populate('customer', 'name')
    .sort({ createdAt: -1 })
    .limit(10);

  if (req.user) {
    req.user.recentlyViewed = [
      product._id,
      ...req.user.recentlyViewed.filter((id) => String(id) !== String(product._id)),
    ].slice(0, 12);
    await req.user.save();
  }

  success(res, { product: withDistance(product, getUserPoint(req.query.lat, req.query.lng)), reviews });
});

const homeFeed = asyncHandler(async (req, res) => {
  const { lat, lng } = req.query;
  const userPoint = getUserPoint(lat, lng) || { lat: 25.5941, lng: 85.1376 };

  const [popular, newest, food, gadgets, interior, heroSettings] = await Promise.all([
    Product.find({ isActive: true, isApproved: true }).populate('shop').sort({ rating: -1 }).limit(8),
    Product.find({ isActive: true, isApproved: true }).populate('shop').sort({ createdAt: -1 }).limit(8),
    Product.find({ category: 'food', isActive: true, isApproved: true }).populate('shop').sort({ rating: -1 }).limit(6),
    Product.find({ category: 'gadgets', isActive: true, isApproved: true }).populate('shop').sort({ rating: -1 }).limit(6),
    Product.find({ category: 'interior', isActive: true, isApproved: true }).populate('shop').sort({ rating: -1 }).limit(6),
    HeroSettings.findOne({ key: 'homepage' }).select('images'),
  ]);

  const mapProducts = (list) => list.map((item) => withDistance(item, userPoint));

  success(res, {
    popular: mapProducts(popular),
    newest: mapProducts(newest),
    food: mapProducts(food),
    gadgets: mapProducts(gadgets),
    interior: mapProducts(interior),
    heroImages: heroSettings?.images?.length ? heroSettings.images : defaultHeroImages,
  });
});

const recentlyViewed = asyncHandler(async (req, res) => {
  if (!req.user) return success(res, { items: [] });
  const user = await User.findById(req.user._id).populate({
    path: 'recentlyViewed',
    populate: { path: 'shop' },
  });
  success(res, { items: user.recentlyViewed || [] });
});

const listShops = asyncHandler(async (req, res) => {
  const filter = { isActive: true, isVerified: true, isSuspended: false };
  if (req.query.category) filter.category = req.query.category;
  const shops = await Shop.find(filter).sort({ rating: -1 });
  success(res, { items: shops });
});

const getShop = asyncHandler(async (req, res) => {
  const shop = await Shop.findById(req.params.id);
  if (!shop) throw new ApiError(404, 'Shop not found');
  const products = await Product.find({ shop: shop._id, isActive: true, isApproved: true });
  success(res, { shop, products });
});

module.exports = {
  listProducts,
  getProduct,
  homeFeed,
  recentlyViewed,
  listShops,
  getShop,
};
