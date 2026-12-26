'use strict';
const mysql = require('mysql2/promise');
const { env } = require('./env');

const pool = mysql.createPool({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    database: env.db.name,
    connectionLimit: 5,
    allowPublicKeyRetrieval: true,
    ssl: false,
});

module.exports = { pool };
