var crypto = require('node:crypto');

function stableJson(value, topLevel) {
  if (Array.isArray(value)) {
    return '[' + value.map(function (entry) { return stableJson(entry, false); }).join(',') + ']';
  }
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().filter(function (key) {
      return value[key] !== undefined && !(topLevel && key === 'requestId');
    }).map(function (key) {
      return JSON.stringify(key) + ':' + stableJson(value[key], false);
    }).join(',') + '}';
  }
  return JSON.stringify(value);
}

exports.identify = function (body, header, label) {
  label = label || 'Checkout';
  var id = header === undefined ? body.requestId : header;
  if (id === undefined) return { ok: true };
  if (typeof id !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(id)) {
    return { ok: false, error: label + ' request ID must contain 1-128 letters, numbers, dots, underscores, colons or hyphens' };
  }
  if (header !== undefined && body.requestId !== undefined && body.requestId !== header) {
    return { ok: false, error: label + ' request IDs in the header and body must match' };
  }
  return { ok: true, id: id,
    fingerprint: crypto.createHash('sha256').update(stableJson(body, true)).digest('hex') };
};
