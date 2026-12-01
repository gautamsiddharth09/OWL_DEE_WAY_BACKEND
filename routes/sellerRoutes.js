const express = require('express');
const controller = require('../controllers/sellerController');
const { auth } = require('../middleware/auth');
const { allowRoles } = require('../middleware/roles');

const router = express.Router();
router.use(auth, allowRoles('seller', 'admin'));

router.get('/shop', controller.getMyShop);
router.patch('/shop', controller.updateShop);
router.get('/products', controller.listProducts);
router.post('/products', controller.upsertProduct);
router.patch('/products/:id', controller.upsertProduct);
router.get('/orders', controller.sellerOrders);
router.get('/reviews', controller.sellerReviews);
router.get('/stats', controller.sellerStats);
router.get('/requests', controller.openRequests);
router.post('/requests/:id/quote', controller.quoteRequest);

module.exports = router;
