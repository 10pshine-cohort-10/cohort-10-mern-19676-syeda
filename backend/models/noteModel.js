const db = require('../config/db');

const Note = {
  getAllByUserId: async (userId) => {
    try {
      const [rows] = await db.execute(
        'SELECT * FROM notes WHERE user_id = ? ORDER BY created_at DESC',
        [userId]
      );
      return rows;
    } catch (error) {
      const err = new Error('Failed to fetch notes');
      err.cause = error;
      throw err;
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
      const err = new Error('Failed to create note');
      err.cause = error;
      throw err;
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
      const err = new Error('Failed to update note');
      err.cause = error;
      throw err;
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
      const err = new Error('Failed to delete note');
      err.cause = error;
      throw err;
    }
  },
};

module.exports = Note;
