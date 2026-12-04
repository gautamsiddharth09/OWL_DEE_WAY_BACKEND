const Joi = require('joi');

const params = Joi.object({
  id: Joi.string().hex().length(24).required(),
}).required();

const updateSupportTicketSchema = Joi.object({
  params,
  body: Joi.object({
    status: Joi.string().valid('open', 'in_progress', 'resolved', 'closed'),
    reply: Joi.string().max(5000).allow(''),
  }).min(1).required(),
});

module.exports = { updateSupportTicketSchema };
