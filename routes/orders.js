var express = require('express');
var store = require('../lib/store');
var inventory = require('../lib/inventory');
var pricing = require('../lib/pricing');
var coupons = require('../lib/coupons');
var orders = require('../lib/orders');
var ledger = require('../lib/ledger');
var cart = require('../lib/cart');
var dates = require('../lib/dates');
var checkout = require('../lib/checkout');

var router = express.Router();

router.get('/orders', function (req, res) {
  var range = dates.validateRange(req.query.from, req.query.to);
  if (!range.ok) return res.status(400).json({ error: range.error });
  var db = store.read();
  var filters = {
    status: req.query.status || 'all',
    search: req.query.search || '',
    from: range.from,
    to: range.to
  };
  res.json(orders.list(db, filters));
});

router.get('/orders/:id', function (req, res) {
  var db = store.read();
  var o = orders.get(db, req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  res.json(o);
});

router.post('/orders', function (req, res) {
  var db = store.read();
  var body = req.body || {};
  var request = checkout.identify(body, req.headers && req.headers['idempotency-key']);
  if (!request.ok) return res.status(400).json({ error: request.error });
  if (request.id) {
    var previous = orders.findByCheckoutRequest(db, request.id);
    if (previous) {
      if (previous.checkoutRequest.fingerprint !== request.fingerprint) {
        return res.status(409).json({ error: 'This checkout request ID was already used for different order details' });
      }
      // Replay before stock, coupon or account checks: those may have changed.
      return res.status(201).json(previous);
    }
  }
  if (body.customer != null && typeof body.customer !== 'string') {
    return res.status(400).json({ error: 'Customer name must be text' });
  }
  if (body.coupon != null && typeof body.coupon !== 'string') {
    return res.status(400).json({ error: 'Coupon code must be text' });
  }
  var customerId = null;
  var custObj = null;
  if (body.customerId !== undefined && body.customerId !== null) {
    if ((typeof body.customerId !== 'number' && typeof body.customerId !== 'string') ||
        (typeof body.customerId === 'string' && !/^[1-9]\d*$/.test(body.customerId)) ||
        !Number.isSafeInteger(Number(body.customerId)) || Number(body.customerId) < 1) {
      return res.status(400).json({ error: 'Customer ID must be a positive whole account ID' });
    }
    customerId = Number(body.customerId);
    custObj = ledger.findCustomer(db, customerId);
    if (!custObj) return res.status(400).json({ error: 'Customer account not found' });
  }
  var status = body.status === undefined ? 'completed' : body.status;
  if (typeof status !== 'string' || ['completed', 'pending'].indexOf(status) === -1) {
    return res.status(400).json({ error: 'New order status must be completed or pending; use the cancellation action to cancel an order' });
  }
  var paymentMode = body.paymentMode === undefined ? 'cash' : body.paymentMode;
  if (typeof paymentMode !== 'string') {
    return res.status(400).json({ error: 'Payment mode must be cash, upi or khata' });
  }
  paymentMode = paymentMode.toLowerCase();
  if (['cash', 'upi', 'khata'].indexOf(paymentMode) === -1) {
    return res.status(400).json({ error: 'Payment mode must be cash, upi or khata' });
  }
  var resolved = cart.resolve(db.products, body.items);
  if (!resolved.ok) return res.status(400).json({ error: resolved.error });
  var items = resolved.items;
  if (!items.length) {
    return res.status(400).json({ error: 'Pick at least one item to place an order' });
  }

  var stock = inventory.check(db.products, items);
  if (!stock.ok) {
    return res.status(409).json({ error: stock.msg });
  }

  var sub = pricing.subtotal(items);
  var rawCoupon = coupons.normalizeCode(body.coupon);
  if (rawCoupon) {
    var checkCoupon = coupons.validate(rawCoupon, sub);
    if (!checkCoupon.valid) {
      return res.status(400).json({ error: checkCoupon.error });
    }
  }

  var totals = pricing.computeTotals(items, rawCoupon);
  var customerName = (body.customer || '').trim() || 'Walk-in';
  if (custObj) customerName = custObj.name;

  if (paymentMode === 'khata') {
    if (!customerId) {
      return res.status(400).json({ error: 'Select a registered Khata customer account for credit billing' });
    }
    var khataRes = ledger.chargeOrderToKhata(db, customerId, totals.total);
    if (!khataRes.ok) {
      return res.status(409).json({ error: khataRes.error });
    }
  }

  inventory.reserve(db.products, items);

  var order = orders.add(db, {
    customer: customerName,
    customerId: customerId,
    paymentMode: paymentMode,
    status: status,
    items: items,
    coupon: rawCoupon,
    pricingSnapshot: totals,
    checkoutRequest: request.id ? { id: request.id, fingerprint: request.fingerprint } : null,
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total
  });

  store.appendAudit(db, 'ORDER_CREATED', 'Order #' + order.id + ' (' + customerName + ') ₹' + order.total.toFixed(2));
  store.write(db);

  res.status(201).json(order);
});

router.post('/orders/:id/cancel', function (req, res) {
  var db = store.read();
  var reason = (req.body && req.body.reason) ? req.body.reason : 'Cancelled from order desk';
  var result = orders.cancel(db, req.params.id, reason);

  if (!result.ok) {
    return res.status(400).json({ error: result.error });
  }

  store.appendAudit(db, 'ORDER_CANCELLED', 'Order #' + result.order.id + ' cancelled');
  store.write(db);

  res.json(result.order);
});

module.exports = router;
