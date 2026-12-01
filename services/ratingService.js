const Review = require('../models/Review');
const Product = require('../models/Product');
const Shop = require('../models/Shop');

const recalcRatings = async (productId, shopId) => {
  const productAgg = await Review.aggregate([
    { $match: { product: productId, isVisible: true } },
    {
      $group: {
        _id: '$product',
        avg: { $avg: { $ifNull: ['$qualityRating', '$rating'] } },
        count: { $sum: 1 },
      },
    },
  ]);

  if (productAgg[0]) {
    await Product.findByIdAndUpdate(productId, {
      rating: Number(productAgg[0].avg.toFixed(1)),
      reviewCount: productAgg[0].count,
    });
  }

  const shopAgg = await Review.aggregate([
    { $match: { shop: shopId, isVisible: true } },
    {
      $group: {
        _id: '$shop',
        avg: { $avg: { $ifNull: ['$sellerRating', '$rating'] } },
        count: { $sum: 1 },
      },
    },
  ]);

  if (shopAgg[0]) {
    await Shop.findByIdAndUpdate(shopId, {
      rating: Number(shopAgg[0].avg.toFixed(1)),
      reviewCount: shopAgg[0].count,
    });
  }
};

module.exports = { recalcRatings };
