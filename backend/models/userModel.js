const db = require('../config/db');
const logger = require('../utils/logger');

const User = {
    findByEmail: async (email) => {
        try {
            const [rows] = await db.execute(
                'SELECT * FROM users WHERE email = ?',
                [email]
            );
            return rows[0];
        } catch (error) {
            logger.error(`Error in User.findByEmail: ${error.message}`);
            throw error;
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
            logger.error(`Error in User.create: ${error.message}`);
            throw error;
        }
    }
};

module.exports = User;