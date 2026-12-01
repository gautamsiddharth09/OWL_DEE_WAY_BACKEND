const express = require('express');
const controller = require('../controllers/productController');
const { optionalAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/', controller.listProducts);
router.get('/home', controller.homeFeed);
router.get('/recent', optionalAuth, controller.recentlyViewed);
router.get('/shops', controller.listShops);
router.get('/shops/:id', controller.getShop);
router.get('/:id', optionalAuth, controller.getProduct);

module.exports = router;
