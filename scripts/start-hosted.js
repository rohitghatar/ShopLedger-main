var hosting = require('../lib/hosting');

async function main() {
  await hosting.prepareDemo();
  var app = require('../server');
  var config = require('../config');
  var server = app.listen(config.port, config.host, function () {
    console.log('ShopLedger hosted demo started. Sample data can reset after restarts or redeploys.');
  });
  server.on('error', function (error) { console.error('Hosted listener failed:', error.code); process.exitCode = 1; });
  process.on('SIGTERM', function () {
    server.close(function () { process.exit(0); });
    setTimeout(function () { process.exit(1); }, 10000).unref();
  });
}
main().catch(function (error) { console.error('Hosted startup failed:', error.message); process.exitCode = 1; });
