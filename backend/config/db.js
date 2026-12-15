const mysql = require('mysql2/promise');
require('dotenv').config();
const logger = require('../utils/logger');

/** @typedef {import('mysql2/promise').Pool} Pool */
/** @typedef {import('mysql2/promise').PoolConnection} PoolConnection */

// Create connection pool using environment variables
/** @type {Pool} */
const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'notes_db',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

// Test the connection
/**
 * Tests the database connection pool by acquiring and releasing a connection.
 * @returns {Promise<void>}
 */
async function testConnection() {
  try {
    /** @type {PoolConnection} */
    const connection = await pool.getConnection();
    logger.info('Database connected successfully to MySQL!');
    connection.release();
  } catch (error) {
    /** @type {Error} */
    const err = /** @type {Error} */ (error);
    logger.error('Database connection failed: ' + err.message);
  }
}

testConnection();

/** @type {Pool} */
module.exports = pool;
