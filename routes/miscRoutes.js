const express = require('express');
const controller = require('../controllers/miscController');
const { auth } = require('../middleware/auth');

const router = express.Router();

router.get('/reviews/public', controller.publicReviews);
router.post('/requests', auth, controller.createRequest);
router.get('/requests/mine', auth, controller.myRequests);
router.get('/notifications', auth, controller.myNotifications);
router.patch('/notifications/read', auth, controller.markRead);
router.get('/wishlist', auth, controller.getWishlist);
router.post('/wishlist', auth, controller.toggleWishlist);
router.get('/coupons/validate', auth, controller.validateCoupon);
router.post('/support', auth, controller.createSupportTicket);
router.get('/support/mine', auth, controller.mySupportTickets);
router.get('/referral', auth, controller.referralInfo);

module.exports = router;
