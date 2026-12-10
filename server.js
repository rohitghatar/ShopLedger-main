var express = require('express');
var bodyParser = require('body-parser');
var path = require('path');

var config = require('./config');
var store = require('./lib/store');
var orders = require('./lib/orders');
var invoice = require('./lib/invoice');
var auth = require('./lib/auth');

var productRoutes = require('./routes/products');
var orderRoutes = require('./routes/orders');
var customerRoutes = require('./routes/customers');
var reportRoutes = require('./routes/reports');

function createApp(options) {
  options = options || {};
  var app = express();
  var access = auth.create(options.auth);
  var web = require('./lib/hosting').webOptions(options.env || process.env);
  app.disable('x-powered-by');
  if (web.trustProxy) app.set('trust proxy', web.trustProxy);
  app.use(function (req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    next();
  });
  // Liveness only: no shop data, accounts or environment values are returned.
  app.get('/healthz', function (req, res) { res.json({ok: true}); });
  app.use(function (req, res, next) {
    var host;
    try { host = new URL('http://' + req.get('host')).hostname; }
    catch (error) { return res.status(400).json({ error: 'Invalid application host' }); }
    var allowed = ['localhost', '127.0.0.1', '[::1]'];
    if (web.publicOrigin) allowed.push(new URL(web.publicOrigin).hostname);
    if (allowed.indexOf(host.toLowerCase()) === -1) return res.status(403).json({ error: 'This host is not configured for ShopLedger' });
    if (!req.secure && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].indexOf(req.ip) === -1) {
      return res.status(403).json({ error: 'Use HTTPS for remote access' });
    }
    next();
  });
  app.use(bodyParser.json({ limit: '100kb' }));
  app.get('/login', function (req, res) { res.sendFile(path.join(__dirname, 'public', 'login.html')); });
  app.get('/js/login.js', function (req, res) { res.sendFile(path.join(__dirname, 'public', 'js', 'login.js')); });
  app.get('/js/session.js', function (req, res) { res.sendFile(path.join(__dirname, 'public', 'js', 'session.js')); });
  app.get('/js/deployment.js', function (req, res) { res.sendFile(path.join(__dirname, 'public', 'js', 'deployment.js')); });
  app.get('/api/deployment', function (req, res) { res.json({demo: web.demo}); });
  app.get('/css/style.css', function (req, res) { res.sendFile(path.join(__dirname, 'public', 'css', 'style.css')); });
  app.post('/api/auth/login', access.login);
  app.get('/api/auth/session', access.protect, access.session);
  app.post('/api/auth/logout', access.protect, access.logout);
  app.use(access.protect, access.permissions);
  app.use(express.static(path.join(__dirname, 'public')));

  app.use('/api', productRoutes);
  app.use('/api', orderRoutes);
  app.use('/api', customerRoutes);
  app.use('/api', reportRoutes);

  app.get('/orders/:id/invoice', function (req, res) {
    var db = store.read();
    var o = orders.get(db, req.params.id);
    if (!o) return res.status(404).send('Order not found');
    res.send(invoice.render(o));
  });
  app.use(function (error, req, res, next) {
    if (res.headersSent) return next(error);
    if (error.code && /^DB_/.test(error.code)) {
      return res.status(error.status || 503).json({ error: error.message });
    }
    var status = error.type === 'entity.parse.failed' ? 400 : error.type === 'entity.too.large' ? 413 : 500;
    if (status === 500) console.error('ShopLedger request failed:', error.code || error.name);
    res.status(status).json({ error: status === 400 ? 'Invalid JSON request' : status === 413 ? 'Request is too large' : 'The request could not be completed. Retry safely or contact the administrator.' });
  });
  return app;
}

var app = createApp();

// app.get('/api/orders/:id/pdf', function (req, res) { ... });  // never finished

if (require.main === module) {
  app.listen(config.port, config.host, function () {
    console.log('ShopLedger listening on http://' + config.host + ':' + config.port);
  });
}

module.exports = app;
module.exports.createApp = createApp;
