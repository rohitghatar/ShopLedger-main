const fs = require('node:fs');
const path = require('node:path');
module.exports = fs.readFileSync(path.join(__dirname, '../public/js/session.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');
