const Joi = require('joi');

const phone = Joi.string().pattern(/^[6-9]\d{9}$/).required().messages({
  'string.pattern.base': 'Enter a valid 10-digit Indian mobile number',
});

const sendOtpSchema = Joi.object({
  body: Joi.object({
    phone,
    name: Joi.string().allow('', null),
  }),
});

const verifyOtpSchema = Joi.object({
  body: Joi.object({
    phone,
    code: Joi.string().required(),
    name: Joi.string().allow('', null),
  }),
});

const passwordLoginSchema = Joi.object({
  body: Joi.object({
    phone,
    password: Joi.string().min(6).required(),
  }),
});

module.exports = {
  sendOtpSchema,
  verifyOtpSchema,
  passwordLoginSchema,
};
