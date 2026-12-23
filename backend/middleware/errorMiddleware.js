const logger = require('../utils/logger');

// 404 Not Found Handler
const notFound = (req, res, next) => {
  const error = new Error(`Route Not Found - ${req.originalUrl}`);
  error.statusCode = 404;
  error.expose = true;
  next(error);
};

// Global Exception Handler
const errorHandler = (err, req, res, next) => {
  const isProduction = process.env.NODE_ENV === 'production';

  const explicitStatus =
    (typeof err.statusCode === 'number' && err.statusCode) ||
    (typeof err.status === 'number' && err.status) ||
    (typeof err.statusCode === 'string' && Number(err.statusCode)) ||
    (typeof err.status === 'string' && Number(err.status));

  let statusCode = explicitStatus;
  if (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) {
    statusCode = res.statusCode && res.statusCode !== 200 ? res.statusCode : 500;
  }
  if (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) {
    statusCode = 500;
  }

  const isServerError = statusCode >= 500;
  const safeClientMessage = isServerError ? 'Internal Server Error' : (err.message || 'Request error');
  const message = isProduction
    ? (isServerError ? (err.expose ? (err.message || safeClientMessage) : 'Internal Server Error') : safeClientMessage)
    : (err.message || safeClientMessage);

  logger.error({
    err,
    message: err && err.message,
    statusCode,
    method: req.method,
    url: req.originalUrl,
  });

  const response = {
    success: false,
    message,
  };

  if (!isProduction && err && err.stack) {
    response.stack = err.stack;
  }

  res.status(statusCode).json(response);
};

module.exports = { notFound, errorHandler };
