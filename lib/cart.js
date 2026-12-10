var inventory = require('./inventory');
var tax = require('./tax');

// Resolve only catalog-owned product details; both preview and checkout use this.
exports.resolve = function (products, rawItems) {
  if (!Array.isArray(rawItems)) return { ok: false, error: 'Items must be an array' };
  var items = [];
  for (var i = 0; i < rawItems.length; i++) {
    var raw = rawItems[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: 'Each item must include a product ID and quantity' };
    }
    if ((typeof raw.id !== 'number' && typeof raw.id !== 'string') ||
        !Number.isSafeInteger(Number(raw.id)) || Number(raw.id) <= 0) {
      return { ok: false, error: 'Product ID must be a positive whole number' };
    }
    var product = inventory.find(products, raw.id);
    if (!product) return { ok: false, error: 'Unknown product ID ' + raw.id };
    if (typeof raw.qty !== 'number' && typeof raw.qty !== 'string') {
      return { ok: false, error: 'Quantity must be a positive whole number for ' + product.name };
    }
    var quantity = Number(raw.qty);
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      return { ok: false, error: 'Quantity must be a positive whole number for ' + product.name };
    }
    items.push({id:product.id,sku:product.sku,name:product.name,hsn:product.hsn,
      price:product.price,qty:quantity,gstRate:tax.getRateForItem(product)});
  }
  return { ok: true, items: items };
};
