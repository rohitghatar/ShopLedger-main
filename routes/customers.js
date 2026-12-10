var express = require('express');
var store = require('../lib/store');
var ledger = require('../lib/ledger');
var requestIds = require('../lib/checkout');

var router = express.Router();

router.get('/customers', function (req, res) {
  var db = store.read();
  res.json({
    customers: ledger.listCustomers(db),
    settlements: (db.settlements || []).slice(0, 25)
  });
});

router.post('/customers/:id/settle', function (req, res) {
  var db = store.read();
  var body = req.body || {};
  var request = requestIds.identify(body, req.headers && req.headers['idempotency-key'], 'Payment');
  if (!request.ok) return res.status(400).json({ error: request.error });

  // Ledger validates and normalizes the submitted amount before mutation.
  var result = ledger.recordSettlement(
    db,
    req.params.id,
    body.amount,
    body.mode,
    body.note,
    request
  );

  if (!result.ok) {
    return res.status(result.status || 400).json({ error: result.error });
  }

  if (!result.replayed) {
    store.appendAudit(
      db,
      'KHATA_SETTLEMENT',
      result.customer.name + ' settled ₹' + result.settlement.amount + ' via ' + result.settlement.mode.toUpperCase()
    );
    store.write(db);
  }

  res.status(201).json({ ok: true, settlement: result.settlement, customer: result.customer });
});

module.exports = router;
