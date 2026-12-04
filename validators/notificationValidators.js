const Joi = require('joi');

const notificationIdSchema = Joi.object({
  params: Joi.object({
    id: Joi.string().hex().length(24).required(),
  }).required(),
});

module.exports = { notificationIdSchema };
