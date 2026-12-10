var express = require('express');
var config = require('../config');
var store = require('../lib/store');
var reports = require('../lib/reports');
var pricing = require('../lib/pricing');
var coupons = require('../lib/coupons');
var cart = require('../lib/cart');

var router = express.Router();

router.get('/reports/dashboard', function (req, res) {
  var db = store.read();
  res.json({
    shop: config.shop,
    summary: reports.getDashboardSummary(db),
    recentAudit: (db.auditLog || []).slice(0, 12)
  });
});

router.get('/reports/gst-reconciliation', function (req, res) {
  var db = store.read();
  res.json(reports.getGstReconciliation(db));
});

// Cart live preview calculation for the POS drawer
router.post('/pricing/preview', function (req, res) {
  var db = store.read();
  var body = req.body || {};
  if (body.coupon != null && typeof body.coupon !== 'string') {
    return res.status(400).json({ error: 'Coupon code must be text' });
  }
  var result = cart.resolve(db.products, body.items === undefined ? [] : body.items);
  if (!result.ok) return res.status(400).json({ error: result.error });
  var resolved = result.items;

  var sub = pricing.subtotal(resolved);
  var code = coupons.normalizeCode(body.coupon);
  var couponStatus = coupons.validate(code, sub);
  var totals = pricing.computeTotals(resolved, couponStatus.valid ? code : '');

  res.json({
    totals: totals,
    couponStatus: couponStatus
  });
});

router.get('/admin/export', function (req, res) {
  if (!req.user || req.user.role !== 'admin') return res.status(403).json({ error: 'Administrator access is required' });
  res.json(store.read());
});

module.exports = router;
