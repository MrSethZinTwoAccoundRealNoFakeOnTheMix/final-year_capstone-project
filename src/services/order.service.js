const orderRepository = require('../repositories/order.repository');
const productRepository = require('../repositories/product.repository');
const variantRepository = require('../repositories/variant.repository');
const identityService = require('./identity.service');
const messengerService = require('./messenger.service');
const telegramService = require('./telegram.service');
const bakongService = require('./bakong.service');
const logger = require('../utils/logger');

/**
 * Validate Messenger identity, consolidate cart items, and verify stock/prices in DB.
 */
function validateAndPrepareCart({ psid, sig, items }) {
  // 1. Mandatory Identity Check
  const idCheck = identityService.verifyToken(psid, sig);
  if (!idCheck.ok) {
    const error = new Error('Checkout requires a verified Messenger identity link.');
    error.status = 403;
    throw error;
  }

  // 2. Validate items array
  if (!items || !Array.isArray(items) || items.length === 0) {
    const error = new Error('Cart cannot be empty.');
    error.status = 400;
    throw error;
  }

  // 3. Consolidate duplicate items in cart by productId + variantId
  const consolidatedMap = new Map();
  for (const item of items) {
    const pId = item.productId || item.id;
    if (!pId) continue;
    const vId = item.variantId || item.variant_id || null;
    const key = `${pId}__${vId || ''}`;
    const qty = parseInt(item.quantity, 10) || 1;
    const existing = consolidatedMap.get(key);
    if (existing) {
      existing.quantity += Math.max(1, qty);
    } else {
      consolidatedMap.set(key, { productId: pId, variantId: vId, quantity: Math.max(1, qty) });
    }
  }

  if (consolidatedMap.size === 0) {
    const error = new Error('Cart contains no valid products.');
    error.status = 400;
    throw error;
  }

  // 4. Calculate totalAmount and verify items in DB (Soft stock check)
  let totalAmount = 0;
  const orderItemsData = [];

  for (const { productId, variantId, quantity } of consolidatedMap.values()) {
    const product = productRepository.findById(productId);
    if (!product) {
      const error = new Error(`Product "${productId}" not found.`);
      error.status = 400;
      throw error;
    }

    let variant = null;
    if (variantId) {
      variant = variantRepository.findById(variantId);
      if (!variant || variant.product_id !== productId) {
        const error = new Error(`Style variant "${variantId}" not found for "${product.name}".`);
        error.status = 400;
        throw error;
      }
    }

    const availableStock = variant ? variant.stock : product.stock;
    const displayName = variant ? `${product.name} (${variant.color_name})` : product.name;

    if (availableStock < quantity) {
      const error = new Error(`Insufficient stock for "${displayName}". Only ${availableStock} available.`);
      error.status = 400;
      throw error;
    }

    const unitPrice = variant ? Number(variant.sell_price || product.sell_price) : Number(product.sell_price);
    const importPrice = variant ? Number(variant.import_price != null ? variant.import_price : (product.import_price || 0)) : Number(product.import_price || 0);
    const photoUrl = (variant && variant.photo_url) ? variant.photo_url : product.photo_url;
    const itemTotal = unitPrice * quantity;
    totalAmount += itemTotal;

    orderItemsData.push({
      productId: product.id,
      variantId: variant ? variant.id : null,
      variantName: variant ? variant.color_name : null,
      name: displayName,
      photo_url: photoUrl,
      quantity,
      unit_price: unitPrice,
      import_price: importPrice,
    });
  }

  return { totalAmount, orderItemsData };
}

/**
 * Prepare a pay-first KHQR session without creating an order in DB yet.
 * Order is only placed once Bakong confirms payment (or customer explicitly taps I've Paid).
 */
async function prepareKhqrSession({ psid, sig, items, customer_name }) {
  const { totalAmount } = validateAndPrepareCart({ psid, sig, items });
  const billNumber = 'ORD-' + Date.now().toString().slice(-6);
  const payment = await bakongService.createPaymentRequest({
    orderId: billNumber,
    totalAmount,
    customerName: customer_name,
  });
  logger.info(`[OrderService] Prepared pay-first KHQR session ${billNumber} ($${totalAmount}). Demo=${payment.demo}`);
  return {
    success: true,
    billNumber,
    total: totalAmount,
    payment,
  };
}

/**
 * Place a new order from customer webview.
 * Performs identity check, cart consolidation, price verification, soft stock check.
 * Stock is NOT decremented here — only at CONFIRMED status (unless KHQR payment was already verified).
 */
async function placeOrder({ psid, sig, items, customer_name, phone, address, note, payment_method, order_id, payment_verified_md5 }) {
  const { totalAmount, orderItemsData } = validateAndPrepareCart({ psid, sig, items });

  // 5. Generate Order ID: ORD- + 6 digits (reuse billNumber from pay-first KHQR session if available)
  const requestedId = typeof order_id === 'string' && /^ORD-\d{6}$/.test(order_id.trim()) ? order_id.trim() : null;
  const orderId = (requestedId && !orderRepository.findById(requestedId))
    ? requestedId
    : 'ORD-' + Date.now().toString().slice(-6);
  const VALID_METHODS = ['COD', 'KHQR', 'VET'];
  const rawMethod = (payment_method || 'COD').toUpperCase();
  const paymentMethod = VALID_METHODS.includes(rawMethod)
    ? rawMethod
    : (rawMethod === 'OTHER' ? 'COD' : 'COD');

  // 6. Persist order in PENDING status
  let initialFbName = null;
  if (psid) {
    const cached = orderRepository.getCachedFacebookProfile(psid);
    if (cached) initialFbName = cached;
  }

  let order = orderRepository.create({
    orderId,
    psid,
    totalAmount,
    customerName: customer_name,
    phone,
    address,
    note,
    paymentMethod,
    items: orderItemsData,
    facebookName: initialFbName,
  });

  logger.info(`[OrderService] Order ${orderId} created in PENDING status (${paymentMethod}). Total: $${totalAmount}`);

  let payment = null;
  let paymentVerified = false;
  if (paymentMethod === 'KHQR') {
    if (payment_verified_md5) {
      const verifyCheck = await bakongService.checkPaymentByMd5(payment_verified_md5);
      if (verifyCheck && verifyCheck.paid) {
        order = orderRepository.confirmOrder(orderId);
        paymentVerified = true;
        payment = {
          enabled: true,
          paid: true,
          md5: payment_verified_md5,
          status: 'CONFIRMED',
          paymentStatus: 'PAID',
          reference: (verifyCheck.data && verifyCheck.data.hash) || null,
        };
        logger.info(`[OrderService] KHQR payment verified for ${orderId} (md5=${payment_verified_md5}) — order confirmed.`);
      }
    }

    if (!paymentVerified) {
      try {
        payment = await bakongService.createPaymentRequest({
          orderId,
          totalAmount,
          customerName: customer_name,
        });
        logger.info(`[OrderService] Bakong payment generated for ${orderId}. Demo=${payment.demo}`);
      } catch (err) {
        logger.error(`[OrderService] Bakong payment generation failed for ${orderId}:`, err.message || err);
        payment = {
          enabled: false,
          demo: true,
          provider: 'BAKONG_DEMO',
          orderId,
          amount: totalAmount,
          amountKHR: Math.round(totalAmount * 4100),
          qrPayload: '',
          qrCode: '',
          status: 'PENDING',
          paymentStatus: 'PENDING',
          message: 'Payment request failed; order remains pending until a real Bakong credential is configured.',
        };
      }
    }
  }

  // 7. Fire-and-forget: Send Messenger Receipt Carousel
  messengerService.sendOrderReceipt(psid, order, orderItemsData).catch((err) => {
    logger.error(`[OrderService] Failed sending receipt for ${orderId}:`, err);
  });

  // 8. Fire-and-forget: Telegram new-order alert to owner (with inline confirm/cancel)
  telegramService.notifyNewOrder(order, orderItemsData).catch((err) => {
    logger.error(`[OrderService] Failed sending Telegram alert for ${orderId}:`, err);
  });

  return {
    success: true,
    orderId,
    total: totalAmount,
    status: order.status,
    paymentMethod,
    paymentVerified,
    payment,
  };
}

/**
 * Confirm order payment and decrement stock atomically.
 * @param {string} orderId 
 */
function confirmOrder(orderId) {
  const updatedOrder = orderRepository.confirmOrder(orderId);
  logger.info(`[OrderService] Order ${orderId} confirmed and stock decremented.`);
  // No separate Telegram notification — owner triggered this themselves
  return updatedOrder;
}

/**
 * Cancel order. If previously CONFIRMED, restores stock.
 * @param {string} orderId 
 */
function cancelOrder(orderId) {
  const updatedOrder = orderRepository.cancelOrder(orderId);
  logger.info(`[OrderService] Order ${orderId} cancelled.`);
  // Notify owner on Telegram (in case cancel came from admin panel, not inline button)
  telegramService.notifyCancelled(orderId).catch(() => {});
  return updatedOrder;
}

/**
 * Mark order as SHIPPED and trigger customer notification.
 * @param {string} orderId 
 */
async function shipOrder(orderId) {
  const updatedOrder = orderRepository.shipOrder(orderId);
  logger.info(`[OrderService] Order ${orderId} marked as SHIPPED.`);

  let notifyResult = { sent: false, reason: 'NO_PSID' };
  if (updatedOrder.psid) {
    try {
      notifyResult = await messengerService.sendShippingNotification(updatedOrder.psid, orderId);
    } catch (err) {
      logger.error(`[OrderService] Failed sending shipping notification for ${orderId}:`, err);
      notifyResult = { sent: false, reason: 'ERROR', error: err.message };
    }
  }

  // Fire-and-forget: Telegram confirmation to owner
  telegramService.notifyShipped(orderId, notifyResult).catch(() => {});

  return {
    ...updatedOrder,
    notification: notifyResult,
  };
}

/**
 * Mark a failed delivery as RETURNED and restore stock.
 * @param {string} orderId 
 */
function returnOrder(orderId) {
  const updatedOrder = orderRepository.returnOrder(orderId);
  logger.info(`[OrderService] Order ${orderId} marked as RETURNED; stock restored.`);
  telegramService.notifyReturned(orderId).catch(() => {});
  return updatedOrder;
}

/**
 * Mark order as COMPLETED (Delivered successfully).
 * Note: Customer notification is intentionally skipped to avoid annoyance.
 * @param {string} orderId
 */
function completeOrder(orderId) {
  const updatedOrder = orderRepository.completeOrder(orderId);
  logger.info(`[OrderService] Order ${orderId} marked as COMPLETED.`);
  return updatedOrder;
}

/**
 * Update delivery type / payment method for an order (while PENDING or CONFIRMED).
 * @param {string} orderId
 * @param {string} deliveryType - 'COD' | 'KHQR' | 'VET'
 */
function updateDeliveryType(orderId, deliveryType) {
  const VALID_METHODS = ['COD', 'KHQR', 'VET'];
  const normalized = (deliveryType || '').toUpperCase();
  if (!VALID_METHODS.includes(normalized)) {
    const error = new Error(`Invalid delivery type '${deliveryType}'. Must be one of: COD, KHQR, VET.`);
    error.status = 400;
    throw error;
  }
  const updatedOrder = orderRepository.updateDeliveryType(orderId, normalized);
  logger.info(`[OrderService] Order ${orderId} delivery type updated to ${normalized}.`);
  return updatedOrder;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Helper to attach resolved Facebook profile name to an order object.
 * Fast & synchronous: checks order column and SQLite cache with zero external network calls.
 */
function attachFacebookName(order) {
  if (!order) return order;
  if (!order.facebook_name && order.psid) {
    const cached = orderRepository.getCachedFacebookProfile(order.psid);
    if (cached) {
      order.facebook_name = cached;
    }
  }
  return order;
}

/**
 * Get all orders for admin review with Facebook profile names attached.
 * Zero-delay response: reads from SQLite immediately and queues paced background resolution for uncached PSIDs.
 */
async function getAllOrders() {
  const orders = orderRepository.findAll();

  // 1. Instantly attach any names already saved in SQLite
  for (const order of orders) {
    attachFacebookName(order);
  }

  // 2. Identify unique PSIDs not yet in SQLite cache (if any)
  const uncachedPsids = [...new Set(
    orders
      .filter((o) => !o.facebook_name && o.psid && orderRepository.getCachedFacebookProfile(o.psid) === undefined)
      .map((o) => o.psid)
  )];

  // 3. Resolve uncached PSIDs in the background with safe pacing (max 1 call per 400ms)
  if (uncachedPsids.length > 0) {
    (async () => {
      for (const psid of uncachedPsids) {
        try {
          await messengerService.getUserProfile(psid);
          await sleep(400); // 400ms pacing protects against Meta burst limits
        } catch (e) {}
      }
    })().catch(() => {});
  }

  return orders;
}

/**
 * Get single order by ID with Facebook name.
 * @param {string} orderId 
 */
async function getOrder(orderId) {
  const order = orderRepository.findById(orderId);
  return attachFacebookName(order);
}

/**
 * Auto-mark orders that have been in transit (SHIPPED) for >= 7 days as COMPLETED.
 * Moves them to archive automatically.
 *
 * @param {number} [daysThreshold=7]
 * @returns {Array<string>} Completed order IDs
 */
function autoDeliverShippedOrders(daysThreshold = 7) {
  const completedIds = orderRepository.autoDeliverShippedOrders(daysThreshold);
  if (completedIds.length > 0) {
    logger.info(`[OrderService] Auto-marked ${completedIds.length} order(s) as COMPLETED (Delivered) after ${daysThreshold} days: ${completedIds.join(', ')}`);
  }
  return completedIds;
}

module.exports = {
  placeOrder,
  prepareKhqrSession,
  confirmOrder,
  cancelOrder,
  shipOrder,
  returnOrder,
  completeOrder,
  autoDeliverShippedOrders,
  updateDeliveryType,
  getAllOrders,
  getOrder,
};
