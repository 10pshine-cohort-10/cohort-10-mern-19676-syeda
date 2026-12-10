import type { RequestHandler } from 'express';

declare const authController: {
  signup: RequestHandler;
  login: RequestHandler;
  forgotPassword: RequestHandler;
  resetPassword: RequestHandler;
};

export = authController;
