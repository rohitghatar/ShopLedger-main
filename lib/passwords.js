var crypto = require('node:crypto');
var settings = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

function derive(password, salt) {
  return new Promise(function (resolve, reject) {
    crypto.scrypt(password, salt, 64, settings, function (error, key) {
      if (error) reject(error); else resolve(key);
    });
  });
}
function parse(hash) {
  return typeof hash === 'string' && /^scrypt\$32768\$8\$3\$([a-f0-9]{32})\$([a-f0-9]{128})$/.exec(hash);
}
exports.isValidHash = function (hash) { return !!parse(hash); };
exports.hash = async function (password) {
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 1024) {
    throw new Error('Use a password of at least 12 characters and at most 1024 bytes');
  }
  var salt = crypto.randomBytes(16).toString('hex');
  var key = await derive(password, salt);
  return 'scrypt$32768$8$3$' + salt + '$' + key.toString('hex');
};
exports.verify = async function (password, hash) {
  var parsed = parse(hash);
  // Unknown accounts take the same expensive derivation path as known accounts.
  var key = await derive(password, parsed ? parsed[1] : '00000000000000000000000000000000');
  var expected = parsed ? Buffer.from(parsed[2], 'hex') : Buffer.alloc(64);
  return crypto.timingSafeEqual(key, expected) && !!parsed;
};
