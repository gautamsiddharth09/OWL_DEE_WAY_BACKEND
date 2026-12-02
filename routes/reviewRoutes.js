const express = require('express');
const controller = require('../controllers/reviewController');
const { auth } = require('../middleware/auth');
const { allowRoles } = require('../middleware/roles');
const uploadProductImages = require('../middleware/productImageUpload');

const router = express.Router();

router.get('/', controller.listReviews);
router.get('/order/:orderId', auth, controller.orderReviews);
router.post('/', auth, uploadProductImages, controller.createReview);
router.post('/:id/reply', auth, allowRoles('admin'), controller.replyReview);

module.exports = router;
