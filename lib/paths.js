var path = require('path');

exports.resolve = function (env) {
  env = env || process.env;
  var directory = env.SHOPLEDGER_DATA_DIR || path.join(__dirname, '..', 'data');
  if (!path.isAbsolute(directory)) throw new Error('SHOPLEDGER_DATA_DIR must be an absolute path');
  return {
    directory: directory,
    database: path.join(directory, 'db.json'),
    users: env.SHOPLEDGER_USERS_FILE || path.join(directory, 'users.json')
  };
};
