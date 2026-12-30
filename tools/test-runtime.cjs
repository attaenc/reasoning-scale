'use strict';
const path = require('node:path');
module.exports = function loadPackage(name) {
  try { return require(name); }
  catch { return require(path.resolve(path.dirname(process.execPath),'..','node_modules',name)); }
};
