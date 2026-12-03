const Joi = require('joi');

const itemsSchema = Joi.array()
  .items(
    Joi.object({
      productId: Joi.string().required(),
      quantity: Joi.number().integer().min(1).required(),
      customNote: Joi.string().allow('', null),
    })
  )
  .min(1)
  .required();

const addressSchema = Joi.object({
  name: Joi.string().required(),
  phone: Joi.string().pattern(/^(?:\+91)?[6-9]\d{9}$/).required(),
  line1: Joi.string().required(),
  area: Joi.string().allow('', null),
  city: Joi.string().default('Patna'),
  pincode: Joi.string().allow('', null),
  landmark: Joi.string().allow('', null),
  lat: Joi.number().allow(null),
  lng: Joi.number().allow(null),
});

const createOrderSchema = Joi.object({
  body: Joi.object({
    shopId: Joi.string().required(),
    items: itemsSchema,
    address: addressSchema.required(),
    deliveryType: Joi.string().valid('seller', 'platform', 'pickup').default('seller'),
    paymentMethod: Joi.string().valid('cod').default('cod'),
    notes: Joi.string().allow('', null),
    couponCode: Joi.string().allow('', null),
    clientRequestId: Joi.string().max(80).allow('', null),
  }),
});

const createCheckoutSchema = Joi.object({
  body: Joi.object({
    orders: Joi.array()
      .items(
        Joi.object({
          shopId: Joi.string().required(),
          items: itemsSchema,
        })
      )
      .min(1)
      .required(),
    address: addressSchema.required(),
    deliveryType: Joi.string().valid('seller', 'platform', 'pickup').default('seller'),
    paymentMethod: Joi.string().valid('cod').default('cod'),
    notes: Joi.string().allow('', null),
    couponCode: Joi.string().allow('', null),
    checkoutAttemptId: Joi.string().max(50).required(),
  }),
});

const statusSchema = Joi.object({
  params: Joi.object({ id: Joi.string().required() }),
  body: Joi.object({
    status: Joi.string().required(),
    cancelReason: Joi.string().allow('', null),
  }),
});
module.exports = { createOrderSchema, createCheckoutSchema, statusSchema };
