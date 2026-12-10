import type { RequestHandler, ErrorRequestHandler } from 'express';

declare const errorMiddleware: {
  notFound: RequestHandler;
  errorHandler: ErrorRequestHandler;
};

export = errorMiddleware;
