const db = require('../config/db');

const User = {
  ensurePasswordResetTable: async () => {
    try {
      await db.execute(`
        CREATE TABLE IF NOT EXISTS password_reset_tokens (
          id INT AUTO_INCREMENT PRIMARY KEY,
          user_id INT NOT NULL,
          token_id VARCHAR(64) NOT NULL,
          token_hash CHAR(64) NOT NULL,
          expires_at DATETIME NOT NULL,
          used_at DATETIME NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_password_reset_token_id (token_id),
          INDEX idx_password_reset_user_id (user_id),
          INDEX idx_password_reset_lookup (token_id, user_id, used_at, expires_at)
        )
      `);
    } catch (error) {
      const err = new Error('Failed to ensure password_reset_tokens table');
      err.cause = error;
      throw err;
    }
  },

  findByEmail: async (email) => {
    try {
      const [rows] = await db.execute('SELECT * FROM users WHERE email = ?', [email]);
      return rows[0];
    } catch (error) {
      const err = new Error('Failed to find user by email');
      err.cause = error;
      throw err;
    }
  },

  create: async (username, email, hashedPassword) => {
    try {
      const [result] = await db.execute(
        'INSERT INTO users (username, email, password) VALUES (?, ?, ?)',
        [username, email, hashedPassword]
      );
      return result.insertId;
    } catch (error) {
      const err = new Error('Failed to create user');
      err.cause = error;
      throw err;
    }
  },

  updatePassword: async (email, hashedPassword) => {
    try {
      const [result] = await db.execute(
        'UPDATE users SET password = ? WHERE email = ?',
        [hashedPassword, email]
      );
      return result.affectedRows;
    } catch (error) {
      const err = new Error('Failed to update user password');
      err.cause = error;
      throw err;
    }
  },

  createPasswordResetToken: async ({ userId, tokenId, tokenHash, expiresInMinutes }) => {
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      // Serialize token issuance per user so concurrent requests cannot leave multiple active tokens.
      await connection.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);

      await connection.execute(
        'UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL',
        [userId]
      );
      const ttlMinutes = Number.isInteger(expiresInMinutes) && expiresInMinutes > 0 ? expiresInMinutes : 15;
      const [result] = await connection.execute(
        'INSERT INTO password_reset_tokens (user_id, token_id, token_hash, expires_at) VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))',
        [userId, tokenId, tokenHash, ttlMinutes]
      );

      await connection.commit();
      return result.insertId;
    } catch (error) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        // preserve original error
      }
      const err = new Error('Failed to create password reset token');
      err.cause = error;
      throw err;
    } finally {
      connection.release();
    }
  },

  invalidatePasswordResetToken: async (tokenId) => {
    try {
      const [result] = await db.execute(
        'UPDATE password_reset_tokens SET used_at = NOW() WHERE token_id = ? AND used_at IS NULL',
        [tokenId]
      );
      return result.affectedRows;
    } catch (error) {
      const err = new Error('Failed to invalidate password reset token');
      err.cause = error;
      throw err;
    }
  },

  findValidPasswordResetToken: async ({ tokenId, tokenHash, userId }) => {
    try {
      const [rows] = await db.execute(
        `SELECT id, user_id, token_id
         FROM password_reset_tokens
         WHERE token_id = ? AND token_hash = ? AND user_id = ? AND used_at IS NULL AND expires_at > NOW()
         LIMIT 1`,
        [tokenId, tokenHash, userId]
      );
      return rows[0] || null;
    } catch (error) {
      const err = new Error('Failed to find password reset token');
      err.cause = error;
      throw err;
    }
  },

  consumePasswordResetTokenAndUpdatePassword: async ({ tokenId, tokenHash, userId, hashedPassword }) => {
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      const [tokenRows] = await connection.execute(
        `SELECT id
         FROM password_reset_tokens
         WHERE token_id = ? AND token_hash = ? AND user_id = ? AND used_at IS NULL AND expires_at > NOW()
         FOR UPDATE`,
        [tokenId, tokenHash, userId]
      );

      if (!tokenRows[0]) {
        await connection.rollback();
        return { consumed: false };
      }

      const [tokenUpdate] = await connection.execute(
        'UPDATE password_reset_tokens SET used_at = NOW() WHERE id = ? AND used_at IS NULL',
        [tokenRows[0].id]
      );

      if (tokenUpdate.affectedRows !== 1) {
        await connection.rollback();
        return { consumed: false };
      }

      const [passwordUpdate] = await connection.execute(
        'UPDATE users SET password = ? WHERE id = ?',
        [hashedPassword, userId]
      );

      if (passwordUpdate.affectedRows !== 1) {
        await connection.rollback();
        const err = new Error('User not found for password reset');
        err.statusCode = 400;
        err.expose = true;
        throw err;
      }

      await connection.commit();
      return { consumed: true };
    } catch (error) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        // preserve original error
      }
      if (error && (error.statusCode || error.expose)) {
        throw error;
      }
      const err = new Error('Failed to consume password reset token');
      err.cause = error;
      throw err;
    } finally {
      connection.release();
    }
  },
};

module.exports = User;
