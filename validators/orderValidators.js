const Joi = require('joi');

const createOrderSchema = Joi.object({
  body: Joi.object({
    shopId: Joi.string().required(),
    items: Joi.array()
      .items(
        Joi.object({
          productId: Joi.string().required(),
          quantity: Joi.number().integer().min(1).required(),
          customNote: Joi.string().allow('', null),
        })
      )
      .min(1)
      .required(),
    address: Joi.object({
      name: Joi.string().required(),
      phone: Joi.string().pattern(/^(?:\+91)?[6-9]\d{9}$/).required(),
      line1: Joi.string().required(),
      area: Joi.string().allow('', null),
      city: Joi.string().default('Patna'),
      pincode: Joi.string().allow('', null),
      landmark: Joi.string().allow('', null),
      lat: Joi.number().allow(null),
      lng: Joi.number().allow(null),
    }).required(),
    deliveryType: Joi.string().valid('seller', 'platform', 'pickup').default('seller'),
    paymentMethod: Joi.string().valid('cod').default('cod'),
    notes: Joi.string().allow('', null),
    couponCode: Joi.string().allow('', null),
    clientRequestId: Joi.string().max(80).allow('', null),
  }),
});

const statusSchema = Joi.object({
  params: Joi.object({ id: Joi.string().required() }),
  body: Joi.object({
    status: Joi.string().required(),
    cancelReason: Joi.string().allow('', null),
    deliveryPartnerId: Joi.string().allow('', null),
  }),
});

module.exports = { createOrderSchema, statusSchema };
