var crypto = require('node:crypto');
var fs = require('fs');
var path = require('path');
var passwords = require('./passwords');
var cookieName = 'shopledger_session';

exports.create = function (options) {
  options = options || {};
  var now = options.now || Date.now;
  var sessions = new Map();
  var attempts = new Map();
  var inflight = 0;
  var lifetime = options.lifetime || 8 * 60 * 60 * 1000;
  var idle = options.idle || 30 * 60 * 1000;
  var usersFile = options.usersFile || process.env.SHOPLEDGER_USERS_FILE || path.join(__dirname, '..', 'data', 'users.json');
  var getUsers = options.getUsers || function () {
    try {
      var data = JSON.parse(fs.readFileSync(usersFile, 'utf8'));
      if (data.version !== 1 || !Array.isArray(data.users)) throw new Error('Invalid user file');
      return data.users;
    } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  };
  function users() {
    var list = getUsers();
    if (!Array.isArray(list)) throw new Error('Invalid accounts');
    var names = new Set();
    list.forEach(function (user) {
      if (!user || typeof user.username !== 'string' || !/^[a-z0-9_.-]{1,64}$/.test(user.username) ||
          ['admin', 'cashier'].indexOf(user.role) === -1 || !passwords.isValidHash(user.passwordHash) || names.has(user.username)) {
        throw new Error('Invalid account configuration');
      }
      names.add(user.username);
    });
    return list;
  }
  function tag(user) { return user.passwordHash + ':' + user.role; }
  function cookie(req) {
    var raw = req.headers.cookie || '';
    if (raw.length > 8192) return null;
    var values = raw.split(';').map(function (part) { return part.trim(); }).filter(function (part) {
      return part.indexOf(cookieName + '=') === 0;
    });
    if (values.length !== 1) return null;
    var value = values[0].slice(cookieName.length + 1);
    return /^[a-f0-9]{64}$/.test(value) ? value : null;
  }
  function sameOrigin(req) {
    var origin = req.get('origin');
    return !origin || origin === (req.secure ? 'https://' : 'http://') + req.get('host');
  }
  function setCookie(req, res, id, age) {
    res.setHeader('Set-Cookie', cookieName + '=' + id + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age + (req.secure ? '; Secure' : ''));
  }
  function resolve(req) {
    var id = cookie(req);
    var session = id && sessions.get(id);
    if (!session) return null;
    if (session.expires <= now() || session.lastSeen + idle <= now()) { sessions.delete(id); return null; }
    var user = users().find(function (entry) { return entry.username === session.username && entry.enabled !== false; });
    if (!user || session.tag !== tag(user)) { sessions.delete(id); return null; }
    session.lastSeen = now();
    return { id: id, session: session, user: { username: user.username, role: user.role } };
  }
  function protect(req, res, next) {
    var current;
    try { current = resolve(req); }
    catch (error) { return res.status(503).json({ error: 'Account configuration is unavailable. Contact the administrator.' }); }
    if (!current) {
      if (req.path.indexOf('/api/') === 0) return res.status(401).json({ error: 'Sign in to continue' });
      return res.redirect('/login');
    }
    req.user = current.user;
    req.authSession = current.session;
    if (['GET', 'HEAD', 'OPTIONS'].indexOf(req.method) === -1) {
      if (!sameOrigin(req) || req.get('x-csrf-token') !== current.session.csrf) {
        return res.status(403).json({ error: 'The request could not be verified. Refresh the page and retry.' });
      }
      if (!req.is('application/json')) return res.status(415).json({ error: 'Send an application/json request' });
    }
    next();
  }
  return {
    protect: protect,
    permissions: function (req, res, next) {
      if (req.user.role === 'admin') return next();
      var resource = req.path.toLowerCase().replace(/\/+$/, '');
      if (resource.indexOf('/api/admin') === 0) return res.status(403).json({ error: 'Administrator access is required' });
      if (req.method === 'GET' || req.method === 'HEAD' ||
          (req.method === 'POST' && ['/api/orders', '/api/pricing/preview'].indexOf(resource) !== -1)) return next();
      res.status(403).json({ error: 'Administrator access is required for this action' });
    },
    login: async function (req, res, next) {
      if (!sameOrigin(req)) return res.status(403).json({ error: 'Sign in from this application' });
      if (!req.is('application/json')) return res.status(415).json({ error: 'Send an application/json request' });
      var body = req.body || {};
      if (typeof body.username !== 'string' || typeof body.password !== 'string' ||
          body.username.length > 64 || Buffer.byteLength(body.password) > 1024) {
        return res.status(400).json({ error: 'Enter a username and password' });
      }
      var list;
      try { list = users(); }
      catch (error) { return res.status(503).json({ error: 'Account configuration is unavailable. Contact the administrator.' }); }
      if (!list.length) return res.status(503).json({ error: 'No accounts are configured. Run the local account setup command first.' });
      var address = req.ip;
      var username = body.username.trim().toLowerCase();
      attempts.forEach(function (entry, key) { if (entry.until <= now()) attempts.delete(key); });
      var keys = ['source:' + address, 'account:' + username];
      var missing = keys.filter(function (key) { return !attempts.has(key); }).length;
      if (attempts.size + missing > 10000 || inflight >= 4) {
        res.setHeader('Retry-After', '900');
        return res.status(429).json({ error: 'Too many sign-in attempts. Try again later.' });
      }
      var buckets = keys.map(function (key) {
        if (!attempts.has(key)) attempts.set(key, { count: 0, until: now() + 15 * 60 * 1000 });
        return attempts.get(key);
      });
      if (buckets.some(function (bucket) { return bucket.count >= 5; })) {
        res.setHeader('Retry-After', '900');
        return res.status(429).json({ error: 'Too many sign-in attempts. Try again later.' });
      }
      // Reserve attempts before password verification so parallel guesses count too.
      buckets.forEach(function (bucket) { bucket.count++; });
      inflight++;
      try {
        var user = list.find(function (entry) { return entry.username === username && entry.enabled !== false; });
        var valid = await passwords.verify(body.password, user && user.passwordHash);
        if (!valid) return res.status(401).json({ error: 'Username or password is incorrect' });
        // A successful login removes only its own reservation, never prior failures
        // against this or another account sharing the same source address.
        buckets.forEach(function (bucket) { bucket.count--; });
        var old = cookie(req);
        if (old) sessions.delete(old);
        sessions.forEach(function (entry, id) { if (entry.expires <= now() || entry.lastSeen + idle <= now()) sessions.delete(id); });
        var sameUser = [];
        sessions.forEach(function (entry, id) { if (entry.username === user.username) sameUser.push(id); });
        while (sameUser.length >= 8) sessions.delete(sameUser.shift());
        if (sessions.size >= 10000) return res.status(503).json({ error: 'Sign-in capacity reached. Try again later.' });
        var id = crypto.randomBytes(32).toString('hex');
        var session = { username: user.username, tag: tag(user), csrf: crypto.randomBytes(32).toString('hex'), expires: now() + lifetime, lastSeen: now() };
        sessions.set(id, session);
        setCookie(req, res, id, Math.floor(lifetime / 1000));
        res.json({ user: { username: user.username, role: user.role }, csrfToken: session.csrf });
      } catch (error) { next(error); }
      finally { inflight--; }
    },
    session: function (req, res) { res.json({ user: req.user, csrfToken: req.authSession.csrf }); },
    logout: function (req, res) {
      sessions.delete(cookie(req));
      setCookie(req, res, '', 0);
      res.json({ ok: true });
    }
  };
};
