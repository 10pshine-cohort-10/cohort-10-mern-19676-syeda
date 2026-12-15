const db = require('../config/db');
const logger = require('../utils/logger');

const User = {
    // Find user by email
    findByEmail: async (email) => {
        try {
            const [rows] = await db.execute(
                'SELECT id, username, email, password, created_at FROM users WHERE email = ?',
                [email]
            );
            return rows[0];
        } catch (error) {
            logger.error(`Error in User.findByEmail: ${error.message}`);
            throw error;
        }
    },

    // Create a new user
    create: async (username, email, hashedPassword) => {
        try {
            const [result] = await db.execute(
                'INSERT INTO users (username, email, password) VALUES (?, ?, ?)',
                [username, email, hashedPassword]
            );
            return result.insertId;
        } catch (error) {
            const dbError = /** @type {{ code?: string }} */ (error);
            if (dbError.code === 'ER_DUP_ENTRY') {
                /** @type {Error & { code: string, statusCode: number }} */
                const dupError = /** @type {Error & { code: string, statusCode: number }} */ (
                    new Error('Email is already registered')
                );
                dupError.code = 'ER_DUP_ENTRY';
                dupError.statusCode = 409;
                throw dupError;
            }
            logger.error(`Error in User.create: ${error.message}`);
            throw error;
        }
    }
};

module.exports = User;