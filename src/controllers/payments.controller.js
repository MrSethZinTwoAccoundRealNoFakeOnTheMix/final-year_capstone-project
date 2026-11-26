'use strict';

const bakongService = require('../services/bakong.service');
const orderService = require('../services/order.service');
const orderRepository = require('../repositories/order.repository');
const logger = require('../utils/logger');

// Orders for which the owner was already alerted (avoids Telegram spam while the client polls)
const alertedOrders = new Set();

/**
 * Receipt payload shown in the customer's "Payment Success" popup.
 */
function buildReceipt(order, check) {
  const usd = Number(order.total_amount);
  return {
    orderId: order.id,
    customerName: order.customer_name || null,
    amountUSD: Number(usd.toFixed(2)),
    amountKHR: Math.round(usd * 4100),
    method: 'Bakong KHQR',
    reference: (check && check.data && check.data.hash) || null,
    paidAt: new Date().toISOString(),
    merchant: 'Jomrous Jewelry',
  };
}

/**
 * POST /api/payments/generate-qr
 */
async function generateQr(req, res, next) {
  try {
    const {
      bakongAccountId,
      merchantName,
      amount,
      currency,
      billNumber,
      storeLabel,
      expiryMinutes,
      merchantCity,
      mobileNumber,
      type,
      merchantId,
      acquiringBank,
    } = req.body || {};

    if (amount == null || amount === '') {
      return res.status(400).json({ success: false, error: 'amount is required and must be a positive number.' });
    }
    if (!billNumber || !String(billNumber).trim()) {
      return res.status(400).json({
        success: false,
        error: 'billNumber is required (unique invoice / order reference).',
      });
    }

    const result = await bakongService.generateKhqr({
      bakongAccountId,
      merchantName,
      amount,
      currency: currency || 'USD',
      billNumber: String(billNumber).trim(),
      storeLabel,
      expiryMinutes: expiryMinutes || 15,
      merchantCity,
      mobileNumber,
      type,
      merchantId,
      acquiringBank,
    });

    return res.json(result);
  } catch (err) {
    logger.error('[Payments] generate-qr error:', err.message);
    if (
      err.message.includes('BAKONG_ACCOUNT_ID') ||
      err.message.includes('Invalid currency') ||
      err.message.includes('positive number') ||
      err.message.includes('Merchant KHQR requires')
    ) {
      return res.status(400).json({ success: false, error: err.message });
    }
    next(err);
  }
}

/**
 * Fire Telegram alert so owner verifies in Bakong app, then taps Confirm.
 * Never auto-confirms stock — that stays a manual owner action.
 */
async function alertOwnerPaymentClaim(order, source) {
  try {
    const telegramService = require('../services/telegram.service');
    if (typeof telegramService.notifyCustomerPaidClaim === 'function') {
      await telegramService.notifyCustomerPaidClaim(order);
      return true;
    }
    // Fallback text if notifyCustomerPaidClaim is not exported yet
    if (typeof telegramService._send === 'function') {
      const totalKHR = (Number(order.total_amount) * 4100).toLocaleString();
      const text =
        `💳 *Payment claim — ${order.id}*\n` +
        `━━━━━━━━━━━━━━━━━━━\n` +
        `👤 ${order.customer_name || 'N/A'} · ${order.phone || ''}\n` +
        `💰 $${Number(order.total_amount).toFixed(2)} (${totalKHR} ៛)\n` +
        `📲 Bakong KHQR (${source})\n` +
        `━━━━━━━━━━━━━━━━━━━\n` +
        `⏰ Open Bakong app, verify the transfer, then tap ✅ Confirm on the order alert.`;
      await telegramService._send(text, { parse_mode: 'Markdown' });
      return true;
    }
  } catch (tgErr) {
    logger.warn('[Payments] Telegram payment-claim notify failed:', tgErr.message);
  }
  return false;
}

/**
 * POST /api/payments/check-status
 * Body: { md5, orderId? }
 *
 * IMPORTANT: Never auto-confirms the order.
 * If Bakong reports PAID while order is still PENDING + KHQR,
 * we only alert Telegram so the owner verifies and confirms manually.
 */
async function checkStatus(req, res, next) {
  try {
    const { md5, orderId } = req.body || {};
    if (!md5 && !orderId) {
      return res.status(400).json({ success: false, error: 'md5 or orderId is required.' });
    }

    let order = null;
    if (orderId) {
      order = orderRepository.findById(orderId);
      if (!order) {
        return res.status(404).json({ success: false, error: 'Order not found.' });
      }
    }

    // Already confirmed / past PENDING — report current state, no further action
    if (order && order.status !== 'PENDING') {
      return res.json({
        success: true,
        paid: ['CONFIRMED', 'SHIPPED', 'COMPLETED'].includes(order.status),
        status: order.status,
        orderStatus: order.status,
        orderId: order.id,
        autoConfirmed: false,
        receipt: ['CONFIRMED', 'SHIPPED', 'COMPLETED'].includes(order.status)
          ? buildReceipt(order, null)
          : null,
        message: `Order is already ${order.status}. No further payment action needed.`,
      });
    }

    if (!md5) {
      return res.json({
        success: true,
        paid: false,
        status: 'PENDING',
        orderStatus: order ? order.status : null,
        reason: 'No md5 provided. Automatic Bakong lookup requires md5 from QR generation.',
      });
    }

    const check = await bakongService.checkPaymentByMd5(md5);

    // Pre-order pay-first check (order not created yet — frontend will place order on paid: true)
    if (!order) {
      return res.json({
        success: true,
        paid: !!check.paid,
        status: check.paid ? 'PAID_DETECTED' : check.status,
        orderStatus: null,
        orderId: null,
        autoConfirmed: false,
        reason: check.reason || null,
        data: check.data || null,
      });
    }

    // Bakong reports paid — alert owner only; do NOT confirmOrder / decrement stock
    if (check.paid && order && order.status === 'PENDING' && order.payment_method === 'KHQR') {
      // Alert the owner only once per order (the client polls this endpoint).
      if (!alertedOrders.has(order.id)) {
        alertedOrders.add(order.id);
        await alertOwnerPaymentClaim(order, 'Bakong API detected payment');
        logger.info(
          `[Payments] Bakong reported PAID for ${order.id} — Telegram notified. Waiting for owner Confirm.`
        );
      }

      return res.json({
        success: true,
        paid: true,
        status: 'PAID_DETECTED',
        orderStatus: 'PENDING',
        orderId: order.id,
        autoConfirmed: false,
        receipt: buildReceipt(order, check),
        message:
          'Payment detected. The shop owner has been notified on Telegram to verify in Bakong and confirm your order.',
      });
    }

    return res.json({
      success: true,
      paid: !!check.paid,
      status: check.status,
      orderStatus: order ? order.status : null,
      orderId: order ? order.id : null,
      autoConfirmed: false,
      reason: check.reason || null,
      data: check.data || null,
    });
  } catch (err) {
    logger.error('[Payments] check-status error:', err.message);
    next(err);
  }
}

/**
 * GET /api/payments/order/:orderId
 * Order summary + live QR for pay.html / popup
 */
async function getOrderPayment(req, res, next) {
  try {
    const { orderId } = req.params;
    const order = orderRepository.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found.' });
    }

    let payment = null;
    if (order.payment_method === 'KHQR' && order.status === 'PENDING') {
      try {
        payment = await bakongService.createPaymentRequest({
          orderId: order.id,
          totalAmount: order.total_amount,
          customerName: order.customer_name,
        });
      } catch (e) {
        logger.warn('[Payments] Re-generate QR failed:', e.message);
      }
    }

    return res.json({
      success: true,
      orderId: order.id,
      status: order.status,
      paymentMethod: order.payment_method,
      total: order.total_amount,
      customerName: order.customer_name,
      payment,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/payments/customer-paid
 * Customer tapped "I've Paid" — records claim; owner still confirms in Bakong / Admin / Telegram.
 * Never auto-confirms stock.
 */
async function customerPaidNotify(req, res, next) {
  try {
    const { orderId } = req.body || {};
    if (!orderId) {
      return res.status(400).json({ success: false, error: 'orderId is required.' });
    }

    const order = orderRepository.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found.' });
    }

    logger.info(`[Payments] Customer marked paid for order ${orderId} (status=${order.status})`);

    if (order.status === 'PENDING') {
      await alertOwnerPaymentClaim(order, 'Customer tapped I\'ve Paid');
    }

    return res.json({
      success: true,
      message:
        'Thank you! The shop owner has been notified on Telegram to verify your payment in Bakong. You will receive a Messenger update once confirmed.',
      orderId: order.id,
      status: order.status,
      autoConfirmed: false,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/payments/khqr-session
 * Validates cart & identity and generates a pay-first KHQR without placing an order yet.
 */
async function createKhqrSession(req, res, next) {
  try {
    const result = await orderService.prepareKhqrSession(req.body || {});
    return res.json(result);
  } catch (err) {
    logger.error('[Payments] khqr-session error:', err.message);
    next(err);
  }
}

module.exports = {
  generateQr,
  createKhqrSession,
  checkStatus,
  getOrderPayment,
  customerPaidNotify,
};