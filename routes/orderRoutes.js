const express = require('express');
const controller = require('../controllers/orderController');
const { auth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { createOrderSchema, statusSchema } = require('../validators/orderValidators');

const router = express.Router();

router.post('/', auth, validate(createOrderSchema), controller.createOrder);
router.get('/mine', auth, controller.myOrders);
router.get('/delivery/mine', auth, controller.deliveryOrders);
router.post('/:id/reorder', auth, controller.reorder);
router.get('/:id/timeline', auth, controller.orderTimeline);
router.post('/:id/return', auth, controller.requestReturn);
router.get('/:id', auth, controller.getOrder);
router.patch('/:id/status', auth, validate(statusSchema), controller.updateStatus);

module.exports = router;
