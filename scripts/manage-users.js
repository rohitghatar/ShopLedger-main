var fs = require('fs');
var path = require('path');
var crypto = require('node:crypto');
var readline = require('node:readline');
var Writable = require('node:stream').Writable;
var passwords = require('../lib/passwords');
var file = process.env.SHOPLEDGER_USERS_FILE || path.join(__dirname, '..', 'data', 'users.json');

function promptPassword(label) {
  if (!process.stdin.isTTY) return Promise.reject(new Error('Run account setup in an interactive terminal; passwords are never accepted as command-line arguments'));
  return new Promise(function (resolve, reject) {
    var muted = new Writable({ write: function (chunk, encoding, done) { done(); } });
    var input = readline.createInterface({ input: process.stdin, output: muted, terminal: true });
    process.stdout.write(label);
    input.on('SIGINT', function () { input.close(); reject(new Error('Account setup cancelled')); });
    input.question('', function (answer) { input.close(); process.stdout.write('\n'); resolve(answer); });
  });
}
async function main() {
  var action = process.argv[2];
  if (!action || action === '--help') {
    console.log('Usage:\n  node scripts/manage-users.js add USERNAME admin|cashier\n  node scripts/manage-users.js set-password USERNAME\n  node scripts/manage-users.js disable USERNAME\nPasswords are prompted without echo. Account changes invalidate existing sessions.');
    return;
  }
  var username = String(process.argv[3] || '').trim().toLowerCase();
  var role = process.argv[4];
  if (!/^[a-z0-9_.-]{1,64}$/.test(username) || ['add', 'set-password', 'disable'].indexOf(action) === -1) throw new Error('Use --help for account commands');
  if (action === 'add' && ['admin', 'cashier'].indexOf(role) === -1) throw new Error('Choose the admin or cashier role');
  var passwordHash;
  if (action !== 'disable') {
    var password = await promptPassword('New password (at least 12 characters): ');
    var confirmation = await promptPassword('Confirm password: ');
    if (password !== confirmation) throw new Error('Passwords do not match');
    passwordHash = await passwords.hash(password);
    password = confirmation = '';
  }
  var lock = file + '.lock';
  var fd = fs.openSync(lock, 'wx', 0o600);
  var temp = file + '.tmp-' + crypto.randomBytes(16).toString('hex');
  try {
    var data;
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; data = { version: 1, users: [] }; }
    if (data.version !== 1 || !Array.isArray(data.users)) throw new Error('Invalid accounts file; restore it before continuing');
    var user = data.users.find(function (entry) { return entry.username === username; });
    if (action === 'add') {
      if (user) throw new Error('Account already exists; use set-password to reset its password');
      data.users.push({ username: username, role: role, passwordHash: passwordHash, enabled: true });
    } else {
      if (!user) throw new Error('Account not found');
      if (action === 'set-password') { user.passwordHash = passwordHash; user.enabled = true; }
      else {
        if (user.role === 'admin' && user.enabled !== false && data.users.filter(function (entry) { return entry.role === 'admin' && entry.enabled !== false; }).length <= 1) throw new Error('Create another administrator before disabling the last active administrator');
        user.enabled = false;
      }
    }
    if (!data.users.some(function (entry) { return entry.role === 'admin' && entry.enabled !== false; })) throw new Error('Create an administrator first');
    var output = fs.openSync(temp, 'wx', 0o600);
    try { fs.writeFileSync(output, JSON.stringify(data, null, 2), 'utf8'); fs.fsyncSync(output); }
    finally { fs.closeSync(output); }
    fs.renameSync(temp, file);
    console.log('Account updated: ' + username + ' (' + (user ? user.role : role) + ')');
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(lock);
    try { fs.unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
main().catch(function (error) { console.error(error.message); process.exitCode = 1; });
