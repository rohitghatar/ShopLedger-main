var store = require('../lib/store');
try {
  if (process.argv.includes('--clear-stale-lock')) store.clearStaleLock();
  store.read();
  console.log('Database is readable. Recovery, if needed, has completed.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
