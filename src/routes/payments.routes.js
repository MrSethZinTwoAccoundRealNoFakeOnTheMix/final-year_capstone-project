'use strict';

const express = require('express');
const router = express.Router();
const paymentsController = require('../controllers/payments.controller');
const { paymentCheckRateLimiter } = require('../middlewares/rateLimiter');

router.post('/generate-qr', paymentCheckRateLimiter, paymentsController.generateQr);
router.post('/khqr-session', paymentCheckRateLimiter, paymentsController.createKhqrSession);
router.post('/check-status', paymentCheckRateLimiter, paymentsController.checkStatus);
router.get('/order/:orderId', paymentsController.getOrderPayment);
router.post('/customer-paid', paymentCheckRateLimiter, paymentsController.customerPaidNotify);

module.exports = router;
