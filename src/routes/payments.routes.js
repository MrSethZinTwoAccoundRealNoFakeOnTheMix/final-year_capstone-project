'use strict';

const express = require('express');
const router = express.Router();
const paymentsController = require('../controllers/payments.controller');
const { orderRateLimiter } = require('../middlewares/rateLimiter');

router.post('/generate-qr', orderRateLimiter, paymentsController.generateQr);
router.post('/khqr-session', orderRateLimiter, paymentsController.createKhqrSession);
router.post('/check-status', orderRateLimiter, paymentsController.checkStatus);
router.get('/order/:orderId', paymentsController.getOrderPayment);
router.post('/customer-paid', orderRateLimiter, paymentsController.customerPaidNotify);

module.exports = router;
