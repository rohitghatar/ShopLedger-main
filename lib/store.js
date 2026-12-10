var fs = require('fs');
var path = require('path');
var crypto = require('node:crypto');

function storageError(code, message, status) {
  var error = new Error(message);
  error.code = code;
  error.status = status || 503;
  return error;
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireValue(valid) {
  if (!valid) throw new Error('Invalid database record');
}

function id(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function money(value, negative) {
  if ((typeof value !== 'number' && typeof value !== 'string') ||
      (typeof value === 'string' && !value.trim())) return false;
  var number = Number(value);
  return Number.isFinite(number) && (negative || number >= 0) && Number.isSafeInteger(Math.round(number * 100));
}

function optionalText(row, fields) {
  fields.forEach(function (key) {
    requireValue(row[key] === undefined || row[key] === null || typeof row[key] === 'string');
  });
}

function validHsn(value) {
  return value === undefined || value === null || typeof value === 'string' ||
    (typeof value === 'number' && Number.isFinite(value));
}

function uniqueRows(rows, validate) {
  var seen = new Set();
  var maximum = 0;
  rows.forEach(function (row) {
    requireValue(record(row) && id(row.id) && !seen.has(row.id));
    seen.add(row.id);
    maximum = Math.max(maximum, row.id);
    validate(row);
  });
  return maximum;
}

function validateRequest(row, key) {
  var value = row[key];
  if (value === undefined) return;
  requireValue(record(value) && typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.fingerprint === 'string' && value.fingerprint.length > 0);
}

function validateSnapshot(order) {
  if (order.pricingSnapshot === undefined || order.pricingSnapshot === null) return; // Historical orders predate snapshots.
  var snapshot = order.pricingSnapshot;
  requireValue(record(snapshot) && snapshot.version === 1 && record(snapshot.totals));
  var totals = snapshot.totals;
  ['subtotal', 'discount', 'taxable', 'tax', 'cgst', 'sgst', 'total'].forEach(function (key) {
    requireValue(typeof totals[key] === 'number' && money(totals[key]));
  });
  requireValue(Array.isArray(totals.lines) && totals.lines.length === order.items.length);
  totals.lines.forEach(function (line) {
    requireValue(record(line));
    ['gstPercent', 'gross', 'discount', 'taxable', 'tax', 'net'].forEach(function (key) {
      requireValue(typeof line[key] === 'number' && money(line[key]));
    });
  });
}

function validateRecords(db) {
  uniqueRows(db.products, function (product) {
    ['name', 'sku', 'category'].forEach(function (key) { requireValue(typeof product[key] === 'string'); });
    requireValue(validHsn(product.hsn));
    requireValue(money(product.price) && Number.isSafeInteger(product.stock) && product.stock >= 0);
    ['reserved', 'reorderLevel'].forEach(function (key) {
      requireValue(product[key] === undefined || product[key] === null || (Number.isSafeInteger(product[key]) && product[key] >= 0));
    });
    requireValue(product.gstRate === undefined || product.gstRate === null || (typeof product.gstRate === 'number' && Number.isFinite(product.gstRate) && product.gstRate >= 0 && product.gstRate <= 100));
  });
  uniqueRows(db.customers, function (customer) {
    requireValue(typeof customer.name === 'string');
    optionalText(customer, ['phone', 'type', 'gstin']);
    ['openingBalance', 'totalBilled', 'totalSettled', 'balance'].forEach(function (key) {
      requireValue(customer[key] === undefined || money(customer[key], true));
    });
    // Invalid legacy credit-limit strings remain visible and block new credit in ledger.js.
    requireValue(customer.creditLimit === undefined || customer.creditLimit === null ||
      typeof customer.creditLimit === 'string' || (typeof customer.creditLimit === 'number' && Number.isFinite(customer.creditLimit)));
  });
  var orderMaximum = uniqueRows(db.orders, function (order) {
    requireValue(typeof order.date === 'string' && Array.isArray(order.items));
    optionalText(order, ['customer', 'coupon', 'status', 'paymentMode', 'cancelledAt', 'cancelReason']);
    requireValue(order.customerId === undefined || order.customerId === null || id(order.customerId));
    ['subtotal', 'discount', 'tax', 'total'].forEach(function (key) { requireValue(money(order[key])); });
    order.items.forEach(function (item) {
      requireValue(record(item) && id(item.id) && typeof item.name === 'string' && money(item.price) &&
        Number.isSafeInteger(item.qty) && item.qty > 0);
      optionalText(item, ['sku']);
      requireValue(validHsn(item.hsn));
      requireValue(item.gstRate === undefined || item.gstRate === null || (typeof item.gstRate === 'number' && Number.isFinite(item.gstRate) && item.gstRate >= 0 && item.gstRate <= 100));
    });
    validateSnapshot(order);
    validateRequest(order, 'checkoutRequest');
  });
  var settlementMaximum = uniqueRows(db.settlements, function (settlement) {
    requireValue(id(settlement.customerId) && typeof settlement.date === 'string' && money(settlement.amount) && Number(settlement.amount) > 0);
    optionalText(settlement, ['customerName', 'mode', 'note']);
    validateRequest(settlement, 'paymentRequest');
  });
  db.auditLog.forEach(function (entry) {
    requireValue(record(entry) && typeof entry.action === 'string');
    optionalText(entry, ['ts', 'details']);
  });
  requireValue(db.nextOrderId > orderMaximum && db.nextSettlementId > settlementMaximum);
}

function ensureStructure(db, strict) {
  if (!db || typeof db !== 'object' || Array.isArray(db)) throw new Error('Invalid database object');
  ['products', 'orders', 'customers', 'settlements', 'auditLog'].forEach(function (key) {
    if (strict && db[key] === undefined) throw new Error('Missing database collection');
    if (db[key] === undefined) db[key] = [];
    if (!Array.isArray(db[key])) throw new Error('Invalid database collection');
  });
  ['nextOrderId', 'nextSettlementId'].forEach(function (key, index) {
    if (strict && db[key] === undefined) throw new Error('Missing database sequence');
    if (db[key] === undefined) db[key] = index === 0 ? 1001 : 501;
    if (!Number.isSafeInteger(db[key]) || db[key] < 1) throw new Error('Invalid database sequence');
  });
  validateRecords(db);
  return db;
}

function createStore(options) {
  options = options || {};
  var io = options.fs || fs;
  var file = options.file || require('./paths').resolve().database;
  var backup = file + '.bak';
  var lock = file + '.lock';
  var snapshots = new WeakMap();
  var alive = options.isProcessAlive || function (pid) {
    try { process.kill(pid, 0); return true; }
    catch (error) { return error.code !== 'ESRCH'; }
  };
  var warn = options.warn || function (message) { console.error(message); };
  function hash(bytes) { return crypto.createHash('sha256').update(bytes).digest('hex'); }
  function load(filename) {
    var raw = io.readFileSync(filename, 'utf8');
    var db;
    try { db = ensureStructure(JSON.parse(raw), true); }
    catch (error) { throw storageError('DB_FORMAT', 'Database contents are invalid'); }
    return { raw: raw, db: db };
  }
  function removeOwnTemp(filename) {
    try { io.unlinkSync(filename); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  function atomicWrite(filename, bytes) {
    var temp = filename + '.tmp-' + crypto.randomBytes(16).toString('hex');
    var descriptor;
    try {
      descriptor = io.openSync(temp, 'wx', 0o600);
      io.writeFileSync(descriptor, bytes, 'utf8');
      io.fsyncSync(descriptor);
      io.closeSync(descriptor);
      descriptor = undefined;
      io.renameSync(temp, filename);
      var directory;
      try {
        directory = io.openSync(path.dirname(filename), 'r');
        io.fsyncSync(directory);
      } catch (error) {
        // Windows may reject directory handles; each data file was already flushed.
        if (['EINVAL', 'EISDIR', 'EPERM', 'EACCES', 'ENOTSUP'].indexOf(error.code) === -1) throw error;
      } finally { if (directory !== undefined) io.closeSync(directory); }
    } finally {
      if (descriptor !== undefined) io.closeSync(descriptor);
      removeOwnTemp(temp);
    }
  }
  function withLock(fn) {
    var descriptor;
    var initialized = false;
    var token = crypto.randomBytes(16).toString('hex');
    try { descriptor = io.openSync(lock, 'wx', 0o600); }
    catch (error) {
      if (error.code === 'EEXIST') throw storageError('DB_BUSY', 'Database is busy or has a recovery lock. Retry shortly; if it persists, stop the servers and run the recovery command.', 409);
      throw storageError('DB_UNAVAILABLE', 'Database lock could not be acquired');
    }
    try {
      io.writeFileSync(descriptor, JSON.stringify({ pid: process.pid, token: token }), 'utf8');
      io.fsyncSync(descriptor);
      initialized = true;
      io.closeSync(descriptor);
      descriptor = undefined;
      return fn();
    } finally {
      if (descriptor !== undefined) io.closeSync(descriptor);
      try {
        if (!initialized) removeOwnTemp(lock);
        else {
          var owner = JSON.parse(io.readFileSync(lock, 'utf8'));
          if (owner.token === token) io.unlinkSync(lock);
        }
      } catch (error) { if (error.code !== 'ENOENT') warn('Database lock needs operator inspection.'); }
    }
  }
  function recover() {
    return withLock(function () {
      try { return load(file); }
      catch (error) { if (['DB_FORMAT', 'ENOENT'].indexOf(error.code) === -1) throw error; }
      var good;
      try { good = load(backup); }
      catch (error) { throw storageError('DB_UNRECOVERABLE', 'Database is unreadable and no valid backup is available. Restore a verified backup before continuing.'); }
      var damaged;
      try { damaged = io.readFileSync(file, 'utf8'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (damaged !== undefined) atomicWrite(file + '.corrupt-' + Date.now() + '-' + crypto.randomBytes(8).toString('hex'), damaged);
      atomicWrite(file, good.raw);
      warn('ShopLedger recovered its database from the last-good backup. Inspect the preserved damaged file and reconcile recent activity.');
      return good;
    });
  }
  return {
    read: function () {
      var result;
      try { result = load(file); }
      catch (error) {
        if (['DB_FORMAT', 'ENOENT'].indexOf(error.code) === -1) throw storageError('DB_UNAVAILABLE', 'Database could not be read');
        result = recover();
      }
      snapshots.set(result.db, hash(result.raw));
      return result.db;
    },
    write: function (db) {
      var expected = snapshots.get(db);
      if (!expected) throw storageError('DB_CONFLICT', 'Database changed or this update has no current snapshot. Reload and retry.', 409);
      return withLock(function () {
        var current = load(file);
        if (hash(current.raw) !== expected) throw storageError('DB_CONFLICT', 'Another process changed the database. Reload and retry.', 409);
        var next;
        try { next = JSON.stringify(ensureStructure(db, true), null, 2); }
        catch (error) { throw storageError('DB_FORMAT', 'Database update contains invalid records'); }
        atomicWrite(backup, current.raw);
        atomicWrite(file, next);
        snapshots.set(db, hash(next));
      });
    },
    clearStaleLock: function () {
      // Maintenance only: stop every server before using this command.
      var raw;
      try { raw = io.readFileSync(lock, 'utf8'); }
      catch (error) { if (error.code === 'ENOENT') return false; throw error; }
      var owner;
      try { owner = JSON.parse(raw); } catch (error) { throw storageError('DB_LOCK_UNKNOWN', 'Lock owner is unknown. Stop all servers and inspect the lock manually.'); }
      if (!Number.isSafeInteger(owner.pid) || owner.pid < 1 || alive(owner.pid)) {
        throw storageError('DB_LOCK_ACTIVE', 'Lock owner may still be running. The lock was left unchanged.');
      }
      io.unlinkSync(lock);
      return true;
    },
    appendAudit: function (db, action, details) {
      if (!db.auditLog) db.auditLog = [];
      db.auditLog.unshift({ ts: new Date().toISOString(), action: action, details: details || '' });
      if (db.auditLog.length > 100) db.auditLog = db.auditLog.slice(0, 100);
    }
  };
}

module.exports = createStore();
module.exports.createStore = createStore;
module.exports.validateDatabase = function (db) { return ensureStructure(db, true); };
