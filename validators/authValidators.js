const Joi = require('joi');

const email = Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(254).required();

const sendOtpSchema = Joi.object({
  body: Joi.object({ email }),
});

const verifyOtpSchema = Joi.object({
  body: Joi.object({
    email,
    otp: Joi.string().pattern(/^\d{6}$/).required(),
  }),
});

const registerCustomerSchema = Joi.object({
  body: Joi.object({
    mobileNumber: Joi.string().pattern(/^[6-9]\d{9}$/).required().messages({
      'string.pattern.base': 'Enter a valid 10-digit Indian mobile number',
    }),
  }),
});

const googleSchema = Joi.object({
  body: Joi.object({
    credential: Joi.string().min(20).max(5000).required(),
  }),
});

const adminLoginSchema = Joi.object({
  body: Joi.object({
    email,
    password: Joi.string().min(1).max(128).required(),
  }).required(),
});

const adminForgotPasswordSchema = Joi.object({
  body: Joi.object({ email }).required(),
});

const adminResetPasswordSchema = Joi.object({
  body: Joi.object({
    token: Joi.string().hex().length(64).required(),
    password: Joi.string()
      .min(12)
      .max(128)
      .pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{12,128}$/)
      .required()
      .messages({
        'string.pattern.base': 'Use at least 12 characters with uppercase, lowercase, a number, and a symbol',
      }),
  }).required(),
});

module.exports = {
  sendOtpSchema,
  verifyOtpSchema,
  registerCustomerSchema,
  googleSchema,
  adminLoginSchema,
  adminForgotPasswordSchema,
  adminResetPasswordSchema,
};
