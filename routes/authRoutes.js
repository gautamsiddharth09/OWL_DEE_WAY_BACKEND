const express = require('express');
const controller = require('../controllers/authController');
const validate = require('../middleware/validate');
const { auth } = require('../middleware/auth');
const {
  sendOtpSchema,
  verifyOtpSchema,
  passwordLoginSchema,
} = require('../validators/authValidators');

const router = express.Router();

router.post('/otp', validate(sendOtpSchema), controller.sendOtp);
router.post('/otp/verify', validate(verifyOtpSchema), controller.verifyOtp);
router.post('/login', validate(passwordLoginSchema), controller.passwordLogin);
router.get('/me', auth, controller.me);
router.patch('/me', auth, controller.updateProfile);
router.post('/addresses', auth, controller.addAddress);
router.post('/referral/apply', auth, controller.applyReferral);

module.exports = router;
