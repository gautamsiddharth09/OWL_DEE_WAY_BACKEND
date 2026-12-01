const express = require('express');
const controller = require('../controllers/reviewController');
const { auth } = require('../middleware/auth');
const { allowRoles } = require('../middleware/roles');

const router = express.Router();

router.get('/', controller.listReviews);
router.post('/', auth, controller.createReview);
router.post('/:id/reply', auth, allowRoles('seller', 'admin'), controller.replyReview);

module.exports = router;
