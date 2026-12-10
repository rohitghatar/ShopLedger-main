var tax = require('./tax');
var coupons = require('./coupons');

function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

exports.round2 = round2;

exports.subtotal = function (items) {
  var s = 0;
  for (var i = 0; i < items.length; i++) {
    s += round2(Number(items[i].price) * Number(items[i].qty));
  }
  return round2(s);
};

exports.discount = function (subtotal, code) {
  return coupons.calculateDiscount(subtotal, code);
};

// Updated Jul 2021 (Vikram):
// 1. Apportion cart-level coupon discount across line items proportionally
// 2. Apply item-specific HSN GST slab (5%, 12%, 18%) on post-discount taxable value
exports.computeTotals = function (items, code) {
  var sub = exports.subtotal(items);
  var disc = exports.discount(sub, code);
  var subPaise = Math.round(sub * 100);
  var discountPaise = Math.round(disc * 100);
  var allocated = 0;
  var discounts = items.map(function (item, index) {
    var grossPaise = Math.round(round2(Number(item.price) * Number(item.qty)) * 100);
    var share = subPaise > 0 ? discountPaise * (grossPaise / subPaise) : 0;
    var base = Math.floor(share);
    allocated += base;
    return {index: index, paise: base, remainder: share - base};
  });
  // Largest remainder allocation preserves the cart discount exactly in paise.
  // Original line order breaks ties, so repeated checkout/invoice calculations agree.
  var residualOrder = discounts.slice().sort(function (a, b) {
    return b.remainder - a.remainder || a.index - b.index;
  });
  for (var remainder = discountPaise - allocated, r = 0; r < remainder; r++) {
    residualOrder[r % residualOrder.length].paise++;
  }

  var totalTax = 0;
  var lineBreakdowns = [];

  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var lineGross = round2(Number(it.price) * Number(it.qty));
    var lineDiscount = discounts[i].paise / 100;
    var lineTaxable = round2(lineGross - lineDiscount);
    var rate = tax.getRateForItem(it);
    var lineTax = round2(lineTaxable * rate);

    totalTax = round2(totalTax + lineTax);
    lineBreakdowns.push({
      id: it.id,
      name: it.name,
      hsn: it.hsn || '',
      gstPercent: Math.round(rate * 100),
      gross: lineGross,
      discount: lineDiscount,
      taxable: lineTaxable,
      tax: lineTax,
      net: round2(lineTaxable + lineTax)
    });
  }

  var taxable = round2(sub - disc);
  var split = tax.splitCgstSgst(totalTax);

  return {
    subtotal: round2(sub),
    discount: round2(disc),
    taxable: taxable,
    tax: round2(totalTax),
    cgst: split.cgst,
    sgst: split.sgst,
    total: round2(taxable + totalTax),
    lines: lineBreakdowns
  };
};
