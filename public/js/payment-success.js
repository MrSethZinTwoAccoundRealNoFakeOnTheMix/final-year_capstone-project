/**
 * Payment Success popup for Bakong KHQR.
 *
 * Usage (after you show the KHQR image to the customer):
 *
 *   JomrousPay.watch({ md5: payment.md5, orderId: payment.orderId });
 *
 * It polls POST /api/payments/check-status every 3s. When Bakong reports the
 * payment, it shows a "Payment Success" popup with a success logo and receipt,
 * then closes it automatically after 15 seconds.
 */
(function () {
  var POLL_MS = 3000;
  var SHOW_MS = 15000;
  var timer = null;
  var autoClose = null;
  var shown = false;

  var css =
    '#jp-overlay{position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;z-index:99999;font-family:system-ui,sans-serif}' +
    '#jp-card{background:#fff;color:#111827;border-radius:18px;width:min(92vw,360px);padding:26px 22px 18px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.35);animation:jp-pop .35s ease}' +
    '@keyframes jp-pop{from{transform:scale(.85);opacity:0}to{transform:scale(1);opacity:1}}' +
    '#jp-card h2{margin:12px 0 2px;font-size:22px;color:#16a34a}' +
    '#jp-card .jp-sub{color:#6b7280;font-size:13px;margin-bottom:14px}' +
    '.jp-check{width:84px;height:84px;margin:0 auto}' +
    '.jp-check circle{fill:none;stroke:#16a34a;stroke-width:5;stroke-dasharray:252;stroke-dashoffset:252;animation:jp-draw .6s .1s forwards}' +
    '.jp-check path{fill:none;stroke:#16a34a;stroke-width:6;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:60;stroke-dashoffset:60;animation:jp-draw .4s .6s forwards}' +
    '@keyframes jp-draw{to{stroke-dashoffset:0}}' +
    '.jp-receipt{border-top:2px dashed #e5e7eb;border-bottom:2px dashed #e5e7eb;padding:12px 0;margin:6px 0 12px;text-align:left;font-size:14px}' +
    '.jp-row{display:flex;justify-content:space-between;gap:12px;padding:4px 0}' +
    '.jp-row span:first-child{color:#6b7280}' +
    '.jp-row span:last-child{color:#111827;font-weight:600;text-align:right;word-break:break-all}' +
    '.jp-total span:last-child{color:#16a34a;font-size:17px}' +
    '#jp-bar{height:4px;background:#e5e7eb;border-radius:4px;overflow:hidden;margin-top:6px}' +
    '#jp-bar i{display:block;height:100%;width:100%;background:#16a34a;transition:width ' + SHOW_MS + 'ms linear}' +
    '#jp-close{margin-top:10px;background:#16a34a;color:#fff;border:0;border-radius:10px;padding:10px 22px;font-size:15px;cursor:pointer}';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function row(label, value, cls) {
    return '<div class="jp-row ' + (cls || '') + '"><span>' + label + '</span><span>' + esc(value) + '</span></div>';
  }

  function close() {
    clearTimeout(autoClose);
    shown = false;
    var el = document.getElementById('jp-overlay');
    if (el) el.remove();
  }

  function show(receipt) {
    if (shown) return;
    close();
    shown = true;

    if (!document.getElementById('jp-style')) {
      var st = document.createElement('style');
      st.id = 'jp-style';
      st.textContent = css;
      document.head.appendChild(st);
    }

    var r = receipt || {};
    var paidAt = r.paidAt ? new Date(r.paidAt).toLocaleString() : new Date().toLocaleString();
    var html =
      '<div id="jp-overlay"><div id="jp-card">' +
      '<svg class="jp-check" viewBox="0 0 84 84"><circle cx="42" cy="42" r="40"/><path d="M24 43l13 13 24-27"/></svg>' +
      '<h2>Payment Success</h2><div class="jp-sub">Thank you for your payment</div>' +
      '<div class="jp-receipt">' +
      row('Merchant', r.merchant || 'Jomrous Jewelry') +
      row('Order', r.orderId || '-') +
      (r.customerName ? row('Customer', r.customerName) : '') +
      row('Method', r.method || 'Bakong KHQR') +
      (r.reference ? row('Reference', r.reference) : '') +
      row('Date', paidAt) +
      row('Amount (KHR)', r.amountKHR != null ? Number(r.amountKHR).toLocaleString() + ' ៛' : '-') +
      row('Total', r.amountUSD != null ? '$' + Number(r.amountUSD).toFixed(2) : '-', 'jp-total') +
      '</div>' +
      '<div id="jp-bar"><i></i></div>' +
      '<button id="jp-close">Close</button>' +
      '</div></div>';

    document.body.insertAdjacentHTML('beforeend', html);
    document.getElementById('jp-close').onclick = close;

    // start the 15-second countdown bar, then auto-close
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        var bar = document.querySelector('#jp-bar i');
        if (bar) bar.style.width = '0%';
      });
    });
    autoClose = setTimeout(close, SHOW_MS);
  }

  function stop() {
    clearInterval(timer);
    timer = null;
  }

  function watch(opts) {
    stop();
    shown = false;
    var busy = false;

    function poll() {
      if (busy) return;
      busy = true;
      fetch('/api/payments/check-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ md5: opts.md5, orderId: opts.orderId }),
      })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.paid) {
            stop();
            show(d.receipt);
            if (typeof opts.onPaid === 'function') opts.onPaid(d);
          }
        })
        .catch(function () { /* keep polling */ })
        .then(function () { busy = false; });
    }

    poll();
    timer = setInterval(poll, POLL_MS);
    return stop;
  }

  window.JomrousPay = { watch: watch, stop: stop, showSuccess: show, close: close };
})();