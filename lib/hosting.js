var fs = require('fs');
var path = require('path');
var crypto = require('node:crypto');
var paths = require('./paths');
var passwords = require('./passwords');

exports.webOptions = function (env) {
  env = env || process.env;
  var render = env.RENDER === 'true';
  var origin = env.SHOPLEDGER_PUBLIC_ORIGIN || (render ? env.RENDER_EXTERNAL_URL : '');
  if (origin) {
    var parsed = new URL(origin);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search ||
        parsed.hash || parsed.pathname !== '/') throw new Error('Public origin must be an HTTPS origin without a path');
    origin = parsed.origin;
  }
  var proxy = false;
  if (env.SHOPLEDGER_TRUST_PROXY === '1') proxy = 'loopback';
  else if (env.SHOPLEDGER_TRUST_PROXY === 'render') {
    if (!render || !origin) throw new Error('Render proxy mode requires Render and a public HTTPS origin');
    // Render is the only ingress to this service. Trust the immediate proxy,
    // rather than all forwarded addresses or arbitrary paths to the app.
    proxy = 1;
  } else if (env.SHOPLEDGER_TRUST_PROXY && env.SHOPLEDGER_TRUST_PROXY !== '0') {
    throw new Error('Unsupported proxy configuration');
  }
  return {publicOrigin: origin, trustProxy: proxy, demo: env.SHOPLEDGER_HOSTED_DEMO === '1'};
};

function validateUsers(data) {
  if (!data || data.version !== 1 || !Array.isArray(data.users)) throw new Error('Invalid hosted accounts');
  var seen = new Set();
  data.users.forEach(function (user) {
    if (!user || typeof user.username !== 'string' || !/^[a-z0-9_.-]{1,64}$/.test(user.username) ||
        seen.has(user.username) || ['admin', 'cashier'].indexOf(user.role) === -1 || !passwords.isValidHash(user.passwordHash)) {
      throw new Error('Invalid hosted account');
    }
    seen.add(user.username);
  });
  if (!data.users.some(function (user) { return user.role === 'admin' && user.enabled !== false; })) {
    throw new Error('A hosted administrator account is required');
  }
}

// First boot only. The source seed is read; every write targets the separate demo directory.
exports.prepareDemo = async function (options) {
  options = options || {};
  var env = options.env || process.env;
  var io = options.fs || fs;
  var location = paths.resolve(env);
  var source = options.seedFile || path.join(__dirname, '..', 'data', 'db.json');
  var web = exports.webOptions(env);
  if (!web.demo || !web.publicOrigin || !env.SHOPLEDGER_DATA_DIR) throw new Error('Hosted demo requires its own data directory and HTTPS origin');
  if (path.resolve(location.directory) === path.resolve(path.dirname(source))) throw new Error('Demo data must be separate from the source seed');
  // Hosted accounts belong alongside the disposable demo data, never in the source tree.
  if (path.resolve(location.users) !== path.resolve(location.directory, 'users.json')) throw new Error('Demo accounts must use the demo data directory');
  function read(file) {
    try { return JSON.parse(io.readFileSync(file, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
  }
  var database = read(location.database);
  var users = read(location.users);
  var validateDatabase = require('./store').validateDatabase;
  if (database !== undefined) validateDatabase(database);
  else {
    database = JSON.parse(io.readFileSync(source, 'utf8'));
    validateDatabase(database);
  }
  if (users !== undefined) validateUsers(users);
  else {
    var username = env.SHOPLEDGER_ADMIN_USERNAME || 'demo-admin';
    if (!/^[a-z0-9_.-]{1,64}$/.test(username)) throw new Error('Invalid hosted administrator username');
    // Read from the hosting secret environment; never accept or log a command-line password.
    var hash = await passwords.hash(env.SHOPLEDGER_ADMIN_PASSWORD);
    users = {version: 1, users: [{username: username, role: 'admin', passwordHash: hash, enabled: true}]};
  }
  io.mkdirSync(location.directory, {recursive: true, mode: 0o700});
  function create(file, value) {
    var temp = file + '.tmp-' + crypto.randomBytes(16).toString('hex');
    var descriptor;
    try {
      descriptor = io.openSync(temp, 'wx', 0o600);
      io.writeFileSync(descriptor, JSON.stringify(value, null, 2), 'utf8');
      io.fsyncSync(descriptor);
      io.closeSync(descriptor);
      descriptor = undefined;
      // An atomic hard-link creation cannot overwrite another startup's file.
      try { io.linkSync(temp, file); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    } finally {
      if (descriptor !== undefined) io.closeSync(descriptor);
      try { io.unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  }
  // All input validation is complete before any account/database file is created.
  if (read(location.database) === undefined) create(location.database, database);
  if (read(location.users) === undefined) create(location.users, users);
  validateDatabase(read(location.database));
  validateUsers(read(location.users));
  return location;
};
