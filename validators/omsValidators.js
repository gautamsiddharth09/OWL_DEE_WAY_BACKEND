const Joi = require('joi');

const params = Joi.object({
  id: Joi.string().hex().length(24).required(),
}).required();

const remarks = Joi.string().max(500).allow('', null);

const statusSchema = Joi.object({
  params,
  body: Joi.object({
    status: Joi.string().valid(
      'NEW_ORDER',
      'PENDING',
      'CONFIRMED',
      'PROCESSING',
      'PACKED',
      'SHIPPED',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'REJECTED',
      'CANCELLED',
      'DELIVERY_FAILED',
      'RETURN_REQUESTED',
      'RETURN_APPROVED',
      'RETURNED',
      'REFUND_INITIATED',
      'REFUNDED'
    ).required(),
    remarks,
  }).required(),
});

const actionRemarksSchema = Joi.object({
  params,
  body: Joi.object({ remarks }).required(),
});

const shippingSchema = Joi.object({
  params,
  body: Joi.object({
    courierName: Joi.string().max(100).allow('', null),
    trackingNumber: Joi.string().max(100).allow('', null),
    trackingUrl: Joi.string().uri({ scheme: ['http', 'https'] }).max(500).allow('', null),
    shippedAt: Joi.date().iso().allow('', null),
    expectedDeliveryAt: Joi.date().iso().allow('', null),
    notes: Joi.string().max(500).allow('', null),
  }).min(1).required(),
});

const returnSchema = Joi.object({
  params,
  body: Joi.object({
    action: Joi.string().valid('approve', 'reject').required(),
    note: Joi.string().max(500).allow('', null),
  }).required(),
});

const refundSchema = Joi.object({
  params,
  body: Joi.object({
    status: Joi.string().valid('REFUND_INITIATED', 'REFUNDED').required(),
    transactionId: Joi.string().max(150).allow('', null),
    remarks,
  }).required(),
});

const idSchema = Joi.object({ params });

module.exports = {
  idSchema,
  statusSchema,
  actionRemarksSchema,
  shippingSchema,
  returnSchema,
  refundSchema,
};
