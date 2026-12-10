var allProducts = [];
var cartQuantities = {}; // productId -> qty
var activeCategory = 'all';
var customersList = [];
var checkoutPending = false;
var checkoutAttempt = null;
var settlementPending = false;
var settlementAttempt = null;
var csrfToken = '';
var currentRole = '';
var sessionGuard;
var previewVersion = 0;
var ordersVersion = 0;

function clearSensitiveData() {
  previewVersion++;
  ordersVersion++;
  allProducts = [];
  cartQuantities = {};
  customersList = [];
  activeCategory = 'all';
  checkoutPending = settlementPending = false;
  checkoutAttempt = settlementAttempt = null;
  csrfToken = currentRole = '';
  ['#products tbody', '#orders tbody', '#customers-table tbody', '#inventory-audit-table tbody', '#recon-table tbody'].forEach(function (selector) {
    var element = document.querySelector(selector);
    if (element) element.innerHTML = '';
  });
  ['customer-select', 'settle-customer', 'settlements-list', 'cart-items-list'].forEach(function (id) {
    var element = document.getElementById(id);
    if (element) element.innerHTML = '';
  });
  ['signed-in-user', 'kpi-revenue', 'kpi-tax', 'kpi-orders', 'kpi-orders-sub', 'kpi-khata', 'kpi-stock', 'kpi-stock-sub',
    'preview-subtotal', 'preview-discount', 'preview-tax', 'preview-total', 'cart-count', 'msg', 'khata-msg',
    'orders-action-msg', 'orders-filter-msg', 'coupon-feedback', 'recon-alert-text', 'recon-summary-pill',
    'badge-orders', 'badge-audit', 'session-message'].forEach(function (id) {
    var element = document.getElementById(id);
    if (element) element.textContent = '';
  });
  ['customer', 'customer-select', 'settle-customer', 'settle-amount', 'settle-note', 'coupon', 'orders-search', 'orders-from', 'orders-to', 'pos-search'].forEach(function (id) {
    var element = document.getElementById(id);
    if (element) element.value = '';
  });
  ['place', 'clear-cart', 'btn-record-settlement'].forEach(function (id) {
    var element = document.getElementById(id);
    if (element) element.disabled = true;
  });
  var panel = document.getElementById('settlement-entry');
  if (panel) panel.hidden = true;
}

function textValue(value) {
  return value == null || typeof value === 'object' ? '' : String(value);
}
function esc(value) {
  return textValue(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function invoiceUrl(id) { return '/orders/' + encodeURIComponent(String(id)) + '/invoice'; }

function createRequestId() {
  var bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  return Array.prototype.map.call(bytes, function (value) {
    return ('0' + value.toString(16)).slice(-2);
  }).join('');
}

function get(url, cb) {
  var ticket = sessionGuard && sessionGuard.capture();
  var x = new XMLHttpRequest();
  x.open('GET', url);
  x.onload = function () {
    if (sessionGuard && !sessionGuard.current(ticket)) return;
    if (x.status === 401) { sessionGuard.check(); return; }
    try {
      cb(JSON.parse(x.responseText), x.status);
    } catch (e) {
      cb(null, x.status);
    }
  };
  x.send();
}

function post(url, data, cb) {
  var ticket = sessionGuard && sessionGuard.capture();
  var x = new XMLHttpRequest();
  var finished = false;
  function finish(status, result) {
    if (finished) return;
    finished = true;
    if (sessionGuard && !sessionGuard.current(ticket)) return;
    cb(status, result);
  }
  x.open('POST', url);
  x.setRequestHeader('Content-Type', 'application/json');
  if (csrfToken) x.setRequestHeader('X-CSRF-Token', csrfToken);
  x.timeout = 30000;
  x.onload = function () {
    if (sessionGuard && !sessionGuard.current(ticket)) return;
    if (x.status === 401) { sessionGuard.check(); return; }
    var parsed = {};
    try {
      parsed = JSON.parse(x.responseText);
    } catch (e) {
      parsed = { error: x.responseText || 'Request failed' };
    }
    finish(x.status, parsed);
  };
  x.onerror = x.ontimeout = x.onabort = function () {
    finish(0, { error: 'The request could not be confirmed' });
  };
  x.send(JSON.stringify(data));
}

function fmtMoney(n) {
  var val = Number(n || 0);
  return '₹' + val.toFixed(2);
}

function loadDashboardSummary() {
  get('/api/reports/dashboard', function (data) {
    if (!data || !data.summary) return;
    var s = data.summary;

    document.getElementById('kpi-revenue').textContent = fmtMoney(s.grossRevenue);
    document.getElementById('kpi-tax').textContent =
      'GST Collected: ' + fmtMoney(s.totalTaxCollected) + ' · Discounts: ' + fmtMoney(s.totalDiscountGiven);

    document.getElementById('kpi-orders').textContent = s.totalOrders + ' Orders';
    document.getElementById('kpi-orders-sub').textContent =
      s.activeOrdersCount + ' active · ' + s.pendingCount + ' pending · ' + s.cancelledCount + ' cancelled';

    document.getElementById('kpi-khata').textContent = fmtMoney(s.totalKhataReceivable);

    var inv = s.inventory || {};
    document.getElementById('kpi-stock').textContent = (inv.totalSkus || 0) + ' SKUs';
    document.getElementById('kpi-stock-sub').textContent =
      (inv.outOfStockCount || 0) + ' out of stock · ' + (inv.lowStockCount || 0) + ' low stock';

    document.getElementById('badge-orders').textContent = s.totalOrders;

    var alertBtn = document.getElementById('recon-alert-btn');
    var alertText = document.getElementById('recon-alert-text');
    var badgeAudit = document.getElementById('badge-audit');

    if (s.reconciliationMismatchCount > 0) {
      alertBtn.className = 'alert-chip';
      alertText.textContent = s.reconciliationMismatchCount + ' Invoice GST Mismatches (Δ ' + fmtMoney(s.reconciliationTotalDelta) + ')';
      badgeAudit.className = 'tab-badge warn';
      badgeAudit.textContent = s.reconciliationMismatchCount;
    } else {
      alertBtn.className = 'alert-chip ok';
      alertText.textContent = 'Invoices & Ledger Balanced';
      badgeAudit.className = 'tab-badge ok';
      badgeAudit.textContent = 'OK';
    }
  });
}

function renderCatalogTable() {
  var search = (document.getElementById('pos-search').value || '').toLowerCase().trim();
  var html = '';

  for (var i = 0; i < allProducts.length; i++) {
    var p = allProducts[i];
    if (activeCategory !== 'all' && p.category !== activeCategory) continue;
    if (search) {
      var match = p.name.toLowerCase().indexOf(search) !== -1 ||
        p.sku.toLowerCase().indexOf(search) !== -1 ||
        String(p.hsn).indexOf(search) !== -1;
      if (!match) continue;
    }

    var sellable = p.sellable != null ? p.sellable : p.stock;
    var stockBadge = '';
    if (sellable <= 0) {
      stockBadge = '<span class="stock-pill out">Out of Stock (0)</span>';
    } else if (sellable <= 2) {
      stockBadge = '<span class="stock-pill low">' + esc(sellable) + ' Left (Low)</span>';
    } else {
      stockBadge = '<span class="stock-pill in">' + esc(sellable) + ' Available</span>';
    }

    var reservedNote = p.reserved ? '<div class="prod-cat">Physical: ' + esc(p.stock) + ' · Reserved: ' + esc(p.reserved) + '</div>' : '';
    var curQty = cartQuantities[p.id] || 0;

    html += '<tr>' +
      '<td><div><span class="sku-code">' + esc(p.sku) + '</span><span class="prod-name">' + esc(p.name) + '</span></div>' +
      '<div class="prod-cat">' + esc(p.category) + ' · per ' + esc(p.unit || 'unit') + '</div></td>' +
      '<td><span class="hsn-badge">HSN ' + esc(p.hsn) + '</span><span class="gst-badge">' + esc(p.gstPercent) + '% GST</span></td>' +
      '<td class="r"><strong>' + fmtMoney(p.price) + '</strong></td>' +
      '<td class="r">' + stockBadge + reservedNote + '</td>' +
      '<td class="c">' +
      '<div class="qty-stepper">' +
      '<button type="button" class="qty-btn" data-product="' + esc(p.id) + '" data-step="-1">-</button>' +
      '<input type="number" min="0" value="' + esc(curQty) + '" id="qty-' + esc(p.id) + '" data-product="' + esc(p.id) + '">' +
      '<button type="button" class="qty-btn" data-product="' + esc(p.id) + '" data-step="1">+</button>' +
      '</div>' +
      '</td>' +
      '</tr>';
  }

  if (!html) {
    html = '<tr><td colspan="5" class="c" style="padding:24px;color:#64748b">No products match the current filter.</td></tr>';
  }

  document.querySelector('#products tbody').innerHTML = html;
}

window.stepQty = function (productId, delta) {
  var current = parseInt(cartQuantities[productId] || 0, 10);
  var next = Math.max(0, current + delta);
  cartQuantities[productId] = next;
  var input = document.getElementById('qty-' + productId);
  if (input) input.value = next;
  updateCartPreview();
};

window.onQtyInput = function (productId, rawVal) {
  var val = parseInt(rawVal, 10);
  if (isNaN(val) || val < 0) val = 0;
  cartQuantities[productId] = val;
  updateCartPreview();
};

function getSelectedCartItems() {
  var items = [];
  for (var i = 0; i < allProducts.length; i++) {
    var p = allProducts[i];
    var q = parseInt(cartQuantities[p.id] || 0, 10);
    if (q > 0) {
      items.push({
        id: p.id,
        name: p.name,
        price: p.price,
        qty: q
      });
    }
  }
  return items;
}

function updateCartPreview() {
  var version = ++previewVersion;
  var items = getSelectedCartItems();
  var countEl = document.getElementById('cart-count');
  var listEl = document.getElementById('cart-items-list');
  var feedbackEl = document.getElementById('coupon-feedback');
  var couponCode = document.getElementById('coupon').value;

  var totalUnits = 0;
  for (var i = 0; i < items.length; i++) {
    totalUnits += items[i].qty;
  }
  countEl.textContent = items.length + ' SKUs, ' + totalUnits + ' units';

  if (!items.length) {
    listEl.className = 'cart-items-empty';
    listEl.innerHTML = 'No items selected yet. Adjust quantities in the catalog table.';
    document.getElementById('preview-subtotal').textContent = '₹0.00';
    document.getElementById('preview-discount').textContent = '-₹0.00';
    document.getElementById('preview-tax').textContent = '₹0.00';
    document.getElementById('preview-total').textContent = '₹0.00';
    feedbackEl.textContent = '';
    return;
  }

  var miniHtml = '';
  for (var j = 0; j < items.length; j++) {
    var it = items[j];
    miniHtml += '<div class="cart-mini-item">' +
      '<span>' + esc(it.name) + ' &times; ' + esc(it.qty) + '</span>' +
      '<strong>' + fmtMoney(it.price * it.qty) + '</strong>' +
      '</div>';
  }
  listEl.className = '';
  listEl.innerHTML = miniHtml;

  post('/api/pricing/preview', { items: items, coupon: couponCode }, function (status, res) {
    if (version !== previewVersion) return;
    if (!res || !res.totals) return;
    var t = res.totals;
    document.getElementById('preview-subtotal').textContent = fmtMoney(t.subtotal);
    document.getElementById('preview-discount').textContent = '-' + fmtMoney(t.discount);
    document.getElementById('preview-tax').textContent = fmtMoney(t.tax);
    document.getElementById('preview-total').textContent = fmtMoney(t.total);

    if (couponCode && res.couponStatus) {
      if (res.couponStatus.valid) {
        feedbackEl.className = 'field-hint ok';
        feedbackEl.textContent = 'Promo applied: saved ' + fmtMoney(t.discount);
      } else {
        feedbackEl.className = 'field-hint err';
        feedbackEl.textContent = res.couponStatus.error;
      }
    } else {
      feedbackEl.textContent = '';
    }
  });
}

function loadProducts() {
  get('/api/products', function (data) {
    if (!data) return;
    allProducts = data;
    renderCatalogTable();
    renderInventoryAuditTable();
  });
}

function loadCustomersDropdown() {
  get('/api/customers', function (data) {
    if (!data || !data.customers) return;
    customersList = data.customers;

    var posSelect = document.getElementById('customer-select');
    var settleSelect = document.getElementById('settle-customer');

    var posOpts = '<option value="">-- Walk-in / Custom Name --</option>';
    var settleOpts = '';

    for (var i = 0; i < customersList.length; i++) {
      var c = customersList[i];
      posOpts += '<option value="' + esc(c.id) + '">' + esc(c.name) + ' (' + esc(c.type) + ' · Due: ' + fmtMoney(c.balance) + ')</option>';
      settleOpts += '<option value="' + esc(c.id) + '">' + esc(c.name) + ' (Due: ' + fmtMoney(c.balance) + ')</option>';
    }

    posSelect.innerHTML = posOpts;
    settleSelect.innerHTML = settleOpts;

    renderKhataTable(data.customers, data.settlements || []);
  });
}

function loadOrders() {
  var version = ++ordersVersion;
  var search = document.getElementById('orders-search').value || '';
  var status = document.getElementById('orders-status').value || 'all';
  var from = document.getElementById('orders-from').value || '';
  var to = document.getElementById('orders-to').value || '';

  var qs = '?status=' + encodeURIComponent(status) +
    '&search=' + encodeURIComponent(search) +
    '&from=' + encodeURIComponent(from) +
    '&to=' + encodeURIComponent(to);

  get('/api/orders' + qs, function (data, status) {
    if (version !== ordersVersion) return;
    var filterMsg = document.getElementById('orders-filter-msg');
    if (status !== 200 || !Array.isArray(data)) {
      filterMsg.className = 'err';
      filterMsg.textContent = data && typeof data.error === 'string' ? data.error : 'Unable to load orders';
      document.querySelector('#orders tbody').innerHTML = '';
      return;
    }
    filterMsg.className = '';
    filterMsg.textContent = '';
    var html = '';
    for (var i = 0; i < data.length; i++) {
      var o = data[i];
      var itemSummary = (o.items || []).map(function (it) {
        return esc(it.name) + ' (' + esc(it.qty) + ')';
      }).join(', ');

      var st = o.status || 'completed';
      var statusClass = ['completed', 'pending', 'cancelled'].indexOf(st) !== -1 ? st : 'unknown';
      var cancelBtn = st !== 'cancelled' && currentRole === 'admin'
        ? ' <button type="button" class="btn btn-danger-outline" data-cancel-order="' + esc(o.id) + '">Cancel</button>'
        : '';

      html += '<tr>' +
        '<td><strong>#' + esc(o.id) + '</strong></td>' +
        '<td>' + esc(o.date) + '</td>' +
        '<td><strong>' + esc(o.customer || 'Walk-in') + '</strong></td>' +
        '<td style="max-width:260px;font-size:12px;color:#475569">' + itemSummary + '</td>' +
        '<td><span class="sku-code">' + esc(String(o.paymentMode || 'cash').toUpperCase()) + '</span></td>' +
        '<td>' + (o.coupon ? '<span class="gst-badge">' + esc(o.coupon) + '</span>' : '<span style="color:#94a3b8">-</span>') + '</td>' +
        '<td class="r">' + fmtMoney(o.subtotal) + '</td>' +
        '<td class="r" style="color:#15803d">' + (o.discount ? '-' + fmtMoney(o.discount) : '₹0.00') + '</td>' +
        '<td class="r">' + fmtMoney(o.tax) + '</td>' +
        '<td class="r"><strong>' + fmtMoney(o.total) + '</strong></td>' +
        '<td><span class="status-pill ' + statusClass + '">' + esc(st) + '</span></td>' +
        '<td class="r" style="white-space:nowrap">' +
        '<a class="btn-link" href="' + esc(invoiceUrl(o.id)) + '" target="_blank" rel="noopener">Invoice &nearr;</a>' +
        cancelBtn +
        '</td>' +
        '</tr>';
    }

    if (!html) {
      html = '<tr><td colspan="12" class="c" style="padding:24px;color:#64748b">No orders match the selected criteria.</td></tr>';
    }

    document.querySelector('#orders tbody').innerHTML = html;
  });
}

window.cancelOrder = function (orderId) {
  var msgEl = document.getElementById('orders-action-msg');
  post('/api/orders/' + encodeURIComponent(String(orderId)) + '/cancel', { reason: 'Cancelled from Order Register' }, function (status, res) {
    if (status === 200) {
      msgEl.className = 'ok';
      msgEl.textContent = 'Order #' + orderId + ' has been marked as cancelled and inventory release was triggered.';
      loadOrders();
      loadProducts();
      loadCustomersDropdown();
      loadDashboardSummary();
    } else {
      msgEl.className = 'err';
      msgEl.textContent = (res && res.error) ? res.error : 'Failed to cancel order';
    }
  });
};

function renderKhataTable(customers, settlements) {
  var html = '';
  for (var i = 0; i < customers.length; i++) {
    var c = customers[i];
    var balColor = c.balance > 0 ? '#b91c1c' : '#15803d';
    html += '<tr>' +
      '<td><strong>' + esc(c.name) + '</strong><div class="prod-cat">' + esc(c.phone) + '</div></td>' +
      '<td><span class="sku-code">' + esc(c.type) + '</span>' +
      (c.gstin ? '<div class="prod-cat">' + esc(c.gstin) + '</div>' : '') + '</td>' +
      '<td class="r">' + (c.creditLimit === null ? '<span class="err">Invalid limit</span>' : fmtMoney(c.creditLimit)) + '</td>' +
      '<td class="r">' + fmtMoney(c.openingBalance) + '</td>' +
      '<td class="r">' + fmtMoney(c.totalBilled) + '</td>' +
      '<td class="r">' + fmtMoney(c.totalSettled) + '</td>' +
      '<td class="r"><strong style="color:' + balColor + '">' + fmtMoney(c.balance) + '</strong></td>' +
      '<td class="r">' + (currentRole === 'admin' ? '<button type="button" class="btn btn-ghost btn-sm" data-settle-customer="' + esc(c.id) + '">Settle</button>' : '') + '</td>' +
      '</tr>';
  }
  document.querySelector('#customers-table tbody').innerHTML = html;

  var feedHtml = '';
  for (var j = 0; j < settlements.length; j++) {
    var s = settlements[j];
    feedHtml += '<div class="settlement-card">' +
      '<div class="settlement-card-top"><span>' + esc(s.customerName) + '</span><span style="color:#15803d">+' + fmtMoney(s.amount) + '</span></div>' +
      '<div class="settlement-card-sub">' + esc(s.date) + ' · ' + esc(textValue(s.mode).toUpperCase()) + ' · ' + esc(s.note || '') + '</div>' +
      '</div>';
  }
  document.getElementById('settlements-list').innerHTML = feedHtml || '<div class="prod-cat">No settlements logged yet.</div>';
}

window.prefillSettlement = function (customerId) {
  document.getElementById('settle-customer').value = String(customerId);
  document.getElementById('settle-amount').focus();
};

function renderInventoryAuditTable() {
  var html = '';
  for (var i = 0; i < allProducts.length; i++) {
    var p = allProducts[i];
    var sellable = p.sellable != null ? p.sellable : p.stock;
    var health = '<span class="stock-pill in">Healthy</span>';
    if (sellable === 0) {
      health = '<span class="stock-pill out">Depleted</span>';
    } else if (sellable <= 2) {
      health = '<span class="stock-pill low">Critical (1-2 Left)</span>';
    } else if (sellable <= p.reorderLevel) {
      health = '<span class="stock-pill low">Below Reorder (' + esc(p.reorderLevel) + ')</span>';
    }

    html += '<tr>' +
      '<td><span class="sku-code">' + esc(p.sku) + '</span></td>' +
      '<td><strong>' + esc(p.name) + '</strong></td>' +
      '<td>' + esc(p.category) + '</td>' +
      '<td><span class="hsn-badge">' + esc(p.hsn) + '</span></td>' +
      '<td class="r">' + esc(p.gstPercent) + '%</td>' +
      '<td class="r">' + fmtMoney(p.price) + '</td>' +
      '<td class="r">' + esc(p.stock) + '</td>' +
      '<td class="r">' + esc(p.reserved || 0) + '</td>' +
      '<td class="r"><strong>' + esc(sellable) + '</strong></td>' +
      '<td>' + health + '</td>' +
      '</tr>';
  }
  document.querySelector('#inventory-audit-table tbody').innerHTML = html;
}

function loadGstReconciliation() {
  get('/api/reports/gst-reconciliation', function (data) {
    if (!data || !data.rows) return;
    var pill = document.getElementById('recon-summary-pill');
    if (data.mismatchCount > 0) {
      pill.className = 'status-pill cancelled';
      pill.textContent = data.mismatchCount + ' of ' + data.totalChecked + ' Orders Mismatched (Δ ' + fmtMoney(data.totalDelta) + ')';
    } else {
      pill.className = 'status-pill completed';
      pill.textContent = 'All ' + data.totalChecked + ' Active Invoices Balanced';
    }

    var html = '';
    for (var i = 0; i < data.rows.length; i++) {
      var r = data.rows[i];
      var badge = r.matched
        ? '<span class="status-pill completed">Matched</span>'
        : '<span class="status-pill cancelled">Mismatch</span>';
      if (!r.matched) {
        var differences = [];
        [['Subtotal', r.subtotalDelta], ['Discount', r.discountDelta], ['Tax', r.taxDelta]].forEach(function (entry) {
          if (Number.isFinite(entry[1]) && Math.abs(entry[1]) >= 0.01) {
            differences.push(entry[0] + ' Δ ' + (entry[1] > 0 ? '+' : '') + fmtMoney(entry[1]));
          }
        });
        if (r.lineConsistencyMatched === false) {
          differences.push('Line amounts do not reconcile');
          ['gross', 'discount', 'taxable', 'tax', 'net'].forEach(function (key) {
            var value = r.lineVariances && r.lineVariances[key];
            if (Number.isFinite(value) && Math.abs(value) >= 0.01) {
              differences.push('Line ' + key + ' Δ ' + (value > 0 ? '+' : '') + fmtMoney(value));
            }
          });
        }
        if (differences.length) badge += '<div class="field-hint">' + differences.map(esc).join('<br>') + '</div>';
      }

      var deltaStr = (r.delta > 0 ? '+' : '') + fmtMoney(r.delta);
      var deltaStyle = r.matched ? 'color:#15803d' : 'color:#b91c1c;font-weight:700';

      html += '<tr>' +
        '<td><a class="btn-link" href="' + esc(invoiceUrl(r.orderId)) + '" target="_blank" rel="noopener">#' + esc(r.orderId) + ' &nearr;</a></td>' +
        '<td>' + esc(r.date) + '</td>' +
        '<td>' + esc(r.customer) + '</td>' +
        '<td>' + (r.coupon ? '<span class="gst-badge">' + esc(r.coupon) + '</span>' : '-') + '</td>' +
        '<td class="r">' + fmtMoney(r.ledgerSubtotal) + '</td>' +
        '<td class="r">-' + fmtMoney(r.ledgerDiscount) + '</td>' +
        '<td class="r">' + fmtMoney(r.ledgerTax) + '</td>' +
        '<td class="r"><strong>' + fmtMoney(r.ledgerTotal) + '</strong></td>' +
        '<td class="r">-' + fmtMoney(r.invoiceDiscount) + '</td>' +
        '<td class="r">' + fmtMoney(r.invoiceTax) + '</td>' +
        '<td class="r"><strong>' + fmtMoney(r.invoiceTotal) + '</strong></td>' +
        '<td class="r" style="' + deltaStyle + '">' + deltaStr + '</td>' +
        '<td>' + badge + '</td>' +
        '</tr>';
    }
    document.querySelector('#recon-table tbody').innerHTML = html;
  });
}

function showTab(which) {
  var tabs = ['new', 'orders', 'khata', 'audit'];
  for (var i = 0; i < tabs.length; i++) {
    var t = tabs[i];
    document.getElementById('view-' + t).style.display = (t === which) ? '' : 'none';
    document.getElementById('tab-' + t).className = (t === which) ? 'tab-link active' : 'tab-link';
  }
  if (which === 'orders') loadOrders();
  if (which === 'khata') loadCustomersDropdown();
  if (which === 'audit') {
    loadGstReconciliation();
    renderInventoryAuditTable();
  }
}

// Event bindings
document.querySelector('#products tbody').onclick = function (event) {
  var button = event.target.closest('button[data-step]');
  if (button) window.stepQty(button.getAttribute('data-product'), Number(button.getAttribute('data-step')));
};
document.querySelector('#products tbody').onchange = function (event) {
  if (event.target.matches('input[data-product]')) window.onQtyInput(event.target.getAttribute('data-product'), event.target.value);
};
document.querySelector('#orders tbody').onclick = function (event) {
  var button = event.target.closest('button[data-cancel-order]');
  if (button && currentRole === 'admin') window.cancelOrder(button.getAttribute('data-cancel-order'));
};
document.querySelector('#customers-table tbody').onclick = function (event) {
  var button = event.target.closest('button[data-settle-customer]');
  if (button && currentRole === 'admin') window.prefillSettlement(button.getAttribute('data-settle-customer'));
};
document.getElementById('sign-out').onclick = function () {
  var button = document.getElementById('sign-out');
  if (button.disabled) return;
  button.disabled = true;
  post('/api/auth/logout', {}, function (status) {
    if (status === 200) { sessionGuard.end(true); return; }
    button.disabled = false;
    document.getElementById('session-message').textContent = 'Could not confirm sign-out. Checking your session.';
    sessionGuard.check();
  });
};
document.getElementById('tab-new').onclick = function () { showTab('new'); return false; };
document.getElementById('tab-orders').onclick = function () { showTab('orders'); return false; };
document.getElementById('tab-khata').onclick = function () { showTab('khata'); return false; };
document.getElementById('tab-audit').onclick = function () { showTab('audit'); return false; };
document.getElementById('recon-alert-btn').onclick = function () { showTab('audit'); };

document.getElementById('pos-search').oninput = function () {
  renderCatalogTable();
};

var catButtons = document.querySelectorAll('#pos-categories .cat-pill');
for (var cIdx = 0; cIdx < catButtons.length; cIdx++) {
  catButtons[cIdx].onclick = function () {
    activeCategory = this.getAttribute('data-cat');
    for (var j = 0; j < catButtons.length; j++) {
      catButtons[j].className = 'cat-pill';
    }
    this.className = 'cat-pill active';
    renderCatalogTable();
  };
}

var promoChips = document.querySelectorAll('#promo-chips .promo-chip');
for (var pIdx = 0; pIdx < promoChips.length; pIdx++) {
  promoChips[pIdx].onclick = function () {
    document.getElementById('coupon').value = this.getAttribute('data-code');
    updateCartPreview();
  };
}

document.getElementById('coupon').oninput = function () {
  updateCartPreview();
};

document.getElementById('customer-select').onchange = function () {
  var val = this.value;
  var walkinGroup = document.getElementById('walkin-name-group');
  if (val) {
    walkinGroup.style.display = 'none';
  } else {
    walkinGroup.style.display = '';
  }
};

document.getElementById('clear-cart').onclick = function () {
  if (checkoutPending) return;
  checkoutAttempt = null;
  cartQuantities = {};
  document.getElementById('coupon').value = '';
  document.getElementById('customer').value = '';
  document.getElementById('customer-select').value = '';
  document.getElementById('walkin-name-group').style.display = '';
  document.getElementById('msg').className = '';
  document.getElementById('msg').innerHTML = '';
  renderCatalogTable();
  updateCartPreview();
};

document.getElementById('place').onclick = function () {
  if (checkoutPending) return;
  var items = getSelectedCartItems();
  var msg = document.getElementById('msg');
  if (!items.length) {
    msg.className = 'err';
    msg.innerHTML = 'Pick at least one item from the catalog';
    return;
  }

  var selectedCustId = document.getElementById('customer-select').value;
  var payload = {
    items: items,
    customerId: selectedCustId ? Number(selectedCustId) : null,
    customer: document.getElementById('customer').value,
    paymentMode: document.getElementById('payment-mode').value,
    status: document.getElementById('order-status').value,
    coupon: document.getElementById('coupon').value
  };
  var signature = JSON.stringify(payload);
  if (!checkoutAttempt || checkoutAttempt.signature !== signature) {
    checkoutAttempt = { id: createRequestId(), signature: signature };
  }
  payload.requestId = checkoutAttempt.id;
  checkoutPending = true;
  var placeButton = document.getElementById('place');
  var clearButton = document.getElementById('clear-cart');
  placeButton.disabled = true;
  clearButton.disabled = true;

  post('/api/orders', payload, function (status, res) {
    checkoutPending = false;
    placeButton.disabled = false;
    clearButton.disabled = false;
    var confirmed = status === 201 && res && Number.isSafeInteger(res.id) && res.id > 0 &&
      typeof res.total === 'number' && Number.isFinite(res.total) && res.total >= 0;
    if (confirmed) {
      checkoutAttempt = null;
      cartQuantities = {};
      msg.className = 'ok';
      msg.innerHTML = '<strong>Order #' + esc(res.id) + ' placed!</strong> Ledger Total: ' + fmtMoney(res.total) +
        ' &middot; <a href="' + esc(invoiceUrl(res.id)) + '" target="_blank" rel="noopener">Open GST Invoice &nearr;</a>';
      loadProducts();
      updateCartPreview();
      loadDashboardSummary();
      loadCustomersDropdown();
    } else {
      msg.className = 'err';
      msg.textContent = status === 0 || status >= 500 || status === 201
        ? 'Could not confirm checkout. Retry without changing the bill to check the same order.'
        : ((res && res.error) ? res.error : 'Order failed');
    }
  });
};

document.getElementById('btn-filter-orders').onclick = function () {
  loadOrders();
};

document.getElementById('btn-reset-orders').onclick = function () {
  document.getElementById('orders-search').value = '';
  document.getElementById('orders-status').value = 'all';
  document.getElementById('orders-from').value = '';
  document.getElementById('orders-to').value = '';
  loadOrders();
};

document.getElementById('btn-record-settlement').onclick = function () {
  if (settlementPending) return;
  var custId = document.getElementById('settle-customer').value;
  var amount = document.getElementById('settle-amount').value; // string from input
  var mode = document.getElementById('settle-mode').value;
  var note = document.getElementById('settle-note').value;
  var khataMsg = document.getElementById('khata-msg');

  var payload = {
    amount: amount,
    mode: mode,
    note: note
  };
  var signature = JSON.stringify({ customerId: custId, payment: payload });
  if (!settlementAttempt || settlementAttempt.signature !== signature) {
    settlementAttempt = { id: createRequestId(), signature: signature };
  }
  payload.requestId = settlementAttempt.id;
  settlementPending = true;
  var button = document.getElementById('btn-record-settlement');
  button.disabled = true;
  post('/api/customers/' + encodeURIComponent(String(custId)) + '/settle', payload, function (status, res) {
    settlementPending = false;
    button.disabled = false;
    if (status === 201) {
      settlementAttempt = null;
      khataMsg.className = 'ok';
      khataMsg.textContent = 'Recorded settlement for ' + res.customer.name + '. Updated balance: ' + fmtMoney(res.customer.balance);
      document.getElementById('settle-amount').value = '';
      document.getElementById('settle-note').value = '';
      loadCustomersDropdown();
      loadDashboardSummary();
    } else {
      khataMsg.className = 'err';
      khataMsg.textContent = status === 0 || status >= 500
        ? 'Could not confirm settlement. Retry without changing the payment details to check the same payment.'
        : ((res && res.error) ? res.error : 'Failed to record settlement');
    }
  });
};

function applySession(data) {
  clearSensitiveData();
  csrfToken = data.csrfToken;
  currentRole = data.user.role;
  document.getElementById('signed-in-user').textContent = data.user.username + ' · ' + currentRole;
  document.getElementById('btn-record-settlement').disabled = currentRole !== 'admin';
  document.getElementById('place').disabled = false;
  document.getElementById('clear-cart').disabled = false;
  document.getElementById('sign-out').disabled = false;
  document.getElementById('payment-mode').value = 'cash';
  document.getElementById('order-status').value = 'completed';
  document.getElementById('settle-mode').value = 'upi';
  document.getElementById('orders-status').value = 'all';
  var settlementPanel = document.getElementById('settlement-entry');
  if (settlementPanel) settlementPanel.hidden = currentRole !== 'admin';
  loadProducts();
  loadCustomersDropdown();
  loadDashboardSummary();
  loadGstReconciliation();
  loadOrders();
}

if (window.ShopLedgerSession) {
  sessionGuard = window.ShopLedgerSession.create({ clear: clearSensitiveData, validated: applySession });
  sessionGuard.check();
} else {
  clearSensitiveData();
  if (document.documentElement) document.documentElement.style.visibility = 'hidden';
  window.location.assign('/login');
}
