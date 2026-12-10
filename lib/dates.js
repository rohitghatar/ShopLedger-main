// Date utilities for ShopLedger (Indian DD/MM/YYYY format)

function pad2(n) {
  return ('0' + n).slice(-2);
}

exports.today = function () {
  var d = new Date();
  return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear();
};

// Canonical YYYY-MM-DD keys sort chronologically for either accepted input format.
exports.normalizeDateKey = function (str) {
  if (typeof str !== 'string') return '';
  var s = str.trim();
  var iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  var display = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (!iso && !display) return '';
  var year = Number(iso ? iso[1] : display[3]);
  var month = Number(iso ? iso[2] : display[2]);
  var day = Number(iso ? iso[3] : display[1]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return '';
  var leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  var days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > days[month - 1]) return '';
  return (iso ? iso[1] : display[3]) + '-' + pad2(month) + '-' + pad2(day);
};

exports.validateRange = function (from, to) {
  var range = { ok: true, from: '', to: '' };
  var values = { from: from, to: to };
  var fields = ['from', 'to'];
  for (var i = 0; i < fields.length; i++) {
    var field = fields[i];
    var value = values[field];
    if (value === undefined || value === '') continue;
    var key = exports.normalizeDateKey(value);
    if (!key) {
      return { ok: false, error: (field === 'from' ? 'From' : 'To') +
        ' date must be a valid date in YYYY-MM-DD or DD/MM/YYYY format' };
    }
    range[field] = key;
  }
  if (range.from && range.to && range.from > range.to) {
    return { ok: false, error: 'From date must be on or before To date' };
  }
  return range;
};

exports.getFiscalYear = function (dateStr) {
  var s = exports.normalizeDateKey(dateStr);
  var parts = s.split('-');
  if (parts.length !== 3) return 'FY21-22';
  var month = parseInt(parts[1], 10);
  var year = parseInt(parts[0], 10);
  if (month >= 4) {
    return 'FY' + String(year).slice(-2) + '-' + String(year + 1).slice(-2);
  }
  return 'FY' + String(year - 1).slice(-2) + '-' + String(year).slice(-2);
};
