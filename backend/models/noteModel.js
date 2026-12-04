const db = require('../config/db');
const logger = require('../utils/logger');

const Note = {
    getAllByUserId: async (userId) => {
        try {
            const [rows] = await db.execute(
                'SELECT * FROM notes WHERE user_id = ? ORDER BY created_at DESC',
                [userId]
            );
            return rows;
        } catch (error) {
            logger.error(`Error in Note.getAllByUserId: ${error.message}`);
            throw error;
        }
    },

    create: async (userId, title, content) => {
        try {
            const [result] = await db.execute(
                'INSERT INTO notes (user_id, title, content) VALUES (?, ?, ?)',
                [userId, title, content]
            );
            return result.insertId;
        } catch (error) {
            logger.error(`Error in Note.create: ${error.message}`);
            throw error;
        }
    },

    update: async (noteId, userId, title, content) => {
        try {
            const [result] = await db.execute(
                'UPDATE notes SET title = ?, content = ? WHERE id = ? AND user_id = ?',
                [title, content, noteId, userId]
            );
            return result.affectedRows;
        } catch (error) {
            logger.error(`Error in Note.update: ${error.message}`);
            throw error;
        }
    },

    delete: async (noteId, userId) => {
        try {
            const [result] = await db.execute(
                'DELETE FROM notes WHERE id = ? AND user_id = ?',
                [noteId, userId]
            );
            return result.affectedRows;
        } catch (error) {
            logger.error(`Error in Note.delete: ${error.message}`);
            throw error;
        }
    }
};

module.exports = Note;