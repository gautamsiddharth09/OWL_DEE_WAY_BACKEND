const express = require('express');
const controller = require('../controllers/authController');
const validate = require('../middleware/validate');
const { auth, optionalAuth, requireTrustedOrigin } = require('../middleware/auth');
const {
  sendOtpSchema,
  verifyOtpSchema,
  registerCustomerSchema,
  googleSchema,
  adminLoginSchema,
  adminForgotPasswordSchema,
  adminResetPasswordSchema,
} = require('../validators/authValidators');
const {
  authRateLimit,
  emailOtpRateLimit,
  adminPasswordResetRateLimit,
} = require('../middleware/authRateLimit');

const router = express.Router();

router.post('/send-otp', requireTrustedOrigin, emailOtpRateLimit, validate(sendOtpSchema), controller.sendRegistrationOtp);
router.post('/verify-otp', requireTrustedOrigin, authRateLimit, validate(verifyOtpSchema), controller.verifyRegistrationOtp);
router.post('/register-customer', requireTrustedOrigin, authRateLimit, validate(registerCustomerSchema), controller.registerCustomer);
router.post('/google', requireTrustedOrigin, authRateLimit, validate(googleSchema), controller.googleLogin);
router.post('/admin/login', requireTrustedOrigin, authRateLimit, validate(adminLoginSchema), controller.adminLogin);
router.post(
  '/admin/forgot-password',
  requireTrustedOrigin,
  adminPasswordResetRateLimit,
  validate(adminForgotPasswordSchema),
  controller.forgotAdminPassword
);
router.post(
  '/admin/reset-password',
  requireTrustedOrigin,
  adminPasswordResetRateLimit,
  validate(adminResetPasswordSchema),
  controller.resetAdminPassword
);
router.post('/logout', requireTrustedOrigin, optionalAuth, controller.logout);
router.get('/me', auth, controller.me);
router.patch('/me', auth, controller.updateProfile);
router.post('/addresses', auth, controller.addAddress);
router.post('/referral/apply', auth, controller.applyReferral);

module.exports = router;
