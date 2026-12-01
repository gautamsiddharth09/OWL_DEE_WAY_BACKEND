const Joi = require('joi');

const deviceSchema = Joi.object({
  body: Joi.object({
    fcmToken: Joi.string().trim().min(20).max(128).pattern(/^[A-Za-z0-9_-]+$/).required(),
    deviceType: Joi.string().valid('android_chrome', 'web').default('web'),
  }).required(),
  params: Joi.object(),
  query: Joi.object(),
});

module.exports = { deviceSchema };
