document.querySelector('.btn-print').addEventListener('click', function () { window.print(); });
var refreshInvoice = false;
if (window.ShopLedgerSession) {
  var guard = window.ShopLedgerSession.create({
    clear: function () { document.querySelector('.sheet').textContent = ''; refreshInvoice = true; },
    validated: function () { if (refreshInvoice) window.location.reload(); }
  });
  guard.check();
} else {
  document.querySelector('.sheet').textContent = '';
  window.location.replace('/login');
}
