import type { RequestHandler } from 'express';

declare const noteController: {
  getNotes: RequestHandler;
  createNote: RequestHandler;
  updateNote: RequestHandler;
  deleteNote: RequestHandler;
};

export = noteController;
