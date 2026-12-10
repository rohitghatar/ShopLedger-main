var dates = require('./dates');

function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

function moneyPaise(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') ||
      (typeof value === 'string' && !value.trim())) return null;
  var paise = Math.round((Number(value) + 1e-9) * 100);
  return Number.isSafeInteger(paise) ? paise : null;
}

// One rule for account display and credit authorization. Zero is an actual limit.
function creditLimit(value) {
  if (value === undefined || value === null) return 5000;
  if ((typeof value !== 'number' && typeof value !== 'string') ||
      (typeof value === 'string' && !value.trim())) return null;
  value = Number(value);
  if (!Number.isFinite(value) || value < 0 || !Number.isSafeInteger(Math.round(value * 100))) return null;
  return round2(value);
}

function balance(customer) {
  return round2(Number(customer.openingBalance || 0) + Number(customer.totalBilled || 0) - Number(customer.totalSettled || 0));
}

function findCustomer(db, id) {
  if (!id || !db.customers) return null;
  for (var i = 0; i < db.customers.length; i++) {
    if (db.customers[i].id == id) return db.customers[i];
  }
  return null;
}

exports.findCustomer = findCustomer;

exports.listCustomers = function (db) {
  return (db.customers || []).map(function (c) {
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      type: c.type || 'Retail',
      gstin: c.gstin || '',
      creditLimit: creditLimit(c.creditLimit),
      openingBalance: c.openingBalance || 0,
      totalBilled: c.totalBilled || 0,
      totalSettled: c.totalSettled || 0,
      balance: balance(c)
    };
  });
};

// Called when an order is placed with paymentMode === 'khata'
exports.chargeOrderToKhata = function (db, customerId, orderTotal) {
  var c = findCustomer(db, customerId);
  if (!c) return { ok: false, error: 'Customer account not found for Khata billing' };

  var limit = creditLimit(c.creditLimit);
  if (limit === null) return { ok: false, error: 'Khata credit limit is invalid for ' + c.name + '. Ask the administrator to correct the account.' };
  if ((typeof orderTotal !== 'number' && typeof orderTotal !== 'string') ||
      (typeof orderTotal === 'string' && !orderTotal.trim())) {
    return { ok: false, error: 'Khata charge must be a finite non-negative amount' };
  }
  orderTotal = Number(orderTotal);
  var currentBalance = balance(c);
  var projected = round2(currentBalance + orderTotal);
  if (!Number.isFinite(orderTotal) || orderTotal < 0 || !Number.isFinite(currentBalance) ||
      !Number.isFinite(projected) || !Number.isSafeInteger(Math.round(projected * 100))) {
    return { ok: false, error: 'Khata charge or account balance is invalid' };
  }

  if (projected > limit) {
    return {
      ok: false,
      error: 'Khata credit limit exceeded for ' + c.name + ' (Limit: ₹' + limit.toFixed(2) + ', Projected: ₹' + projected.toFixed(2) + ')'
    };
  }

  c.totalBilled = round2(Number(c.totalBilled || 0) + orderTotal);
  c.balance = balance(c);
  return { ok: true, customer: c };
};

exports.reverseOrderDebit = function (db, customerId, orderTotal) {
  var c = findCustomer(db, customerId);
  if (!c) return;
  c.totalBilled = Math.max(0, round2((c.totalBilled || 0) - Number(orderTotal)));
  c.balance = balance(c);
};

// Records a customer payment settling their outstanding Khata balance
exports.recordSettlement = function (db, customerId, amount, mode, note, request) {
  var previous = null;
  if (request && request.id) {
    var settlements = db.settlements || [];
    for (var i = 0; i < settlements.length; i++) {
      var identity = settlements[i].paymentRequest;
      if (identity && identity.id === request.id) {
        previous = settlements[i];
        if (identity.fingerprint !== request.fingerprint || previous.customerId != customerId) {
          return { ok: false, status: 409, error: 'This payment request ID was already used for different payment details or customer' };
        }
        break;
      }
    }
  }
  var c = findCustomer(db, customerId);
  if (!c) return { ok: false, error: 'Customer not found' };
  if (previous) return { ok: true, settlement: previous, customer: c, replayed: true };

  mode = mode === undefined || mode === null ? 'upi' : mode;
  if (typeof mode !== 'string' || ['upi', 'cash', 'neft'].indexOf(mode.toLowerCase()) === -1) {
    return { ok: false, error: 'Settlement mode must be upi, cash or neft' };
  }
  mode = mode.toLowerCase();
  note = note === undefined || note === null ? '' : note;
  if (typeof note !== 'string' || note.length > 1000) {
    return { ok: false, error: 'Settlement note must be text of at most 1000 characters' };
  }
  var paid = moneyPaise(amount);
  var opening = moneyPaise(c.openingBalance == null ? 0 : c.openingBalance);
  var billed = moneyPaise(c.totalBilled == null ? 0 : c.totalBilled);
  var settled = moneyPaise(c.totalSettled == null ? 0 : c.totalSettled);
  if (paid === null || paid <= 0) return { ok: false, error: 'Settlement amount must be positive and within the safe monetary range' };
  if (opening === null || billed === null || settled === null ||
      !Number.isSafeInteger(opening + billed) || !Number.isSafeInteger(settled + paid) ||
      !Number.isSafeInteger(opening + billed - (settled + paid))) {
    return { ok: false, error: 'Settlement or resulting account balance exceeds the safe monetary range' };
  }
  // Validate every resulting amount before mutating the account or sequence.
  amount = paid / 100;
  c.totalSettled = (settled + paid) / 100;
  c.balance = (opening + billed - (settled + paid)) / 100;

  var entry = {
    id: db.nextSettlementId++,
    customerId: c.id,
    customerName: c.name,
    date: dates.today(),
    amount: Number(amount),
    mode: mode || 'upi',
    note: note || 'Khata settlement'
  };
  if (request && request.id) {
    entry.paymentRequest = { id: request.id, fingerprint: request.fingerprint };
  }

  if (!db.settlements) db.settlements = [];
  db.settlements.unshift(entry);

  return {
    ok: true,
    settlement: entry,
    customer: c
  };
};
