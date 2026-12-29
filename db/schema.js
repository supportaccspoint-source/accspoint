// PostgreSQL schema for AccsPoint, loaded by db/init.js.
// The original SQLite schema is kept in db/schema.sqlite.sql as a reference for the data migration.
'use strict';
const fs = require('fs');
const path = require('path');

module.exports = fs.readFileSync(path.join(__dirname, 'schema.pg.sql'), 'utf8');
