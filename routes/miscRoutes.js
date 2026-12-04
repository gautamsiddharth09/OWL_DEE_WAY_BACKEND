const express = require('express');
const controller = require('../controllers/miscController');
const { auth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { notificationIdSchema } = require('../validators/notificationValidators');

const router = express.Router();

router.get('/reviews/public', controller.publicReviews);
router.post('/requests', auth, controller.createRequest);
router.get('/requests/mine', auth, controller.myRequests);
router.get('/notifications', auth, controller.myNotifications);
router.get('/notifications/unread-count', auth, controller.unreadNotificationCount);
router.patch('/notifications/:id/read', auth, validate(notificationIdSchema), controller.markNotificationRead);
router.patch('/notifications/read-all', auth, controller.markAllNotificationsRead);
router.delete('/notifications/:id', auth, validate(notificationIdSchema), controller.deleteNotification);
router.get('/wishlist', auth, controller.getWishlist);
router.post('/wishlist', auth, controller.toggleWishlist);
router.get('/coupons/validate', auth, controller.validateCoupon);
router.post('/support', auth, controller.createSupportTicket);
router.get('/support/mine', auth, controller.mySupportTickets);
router.get('/referral', auth, controller.referralInfo);

module.exports = router;
