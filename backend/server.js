const express = require('express');
const cors = require('cors');
require('dotenv').config();
const logger = require('./utils/logger');
const pinoHttp = require('pino-http');
const pool = require('./config/db'); // Database connection import kar rahe hain taake server start hote hi check ho jaye
const authRoutes = require('./routes/authRoutes');
const noteRoutes = require('./routes/noteRoutes');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Pino HTTP logger middleware (har incoming request ko log karega, Authorization header redact karke)
app.use(
  pinoHttp({
    logger,
    redact: ['req.headers.authorization'],
  })
);

// Test Route (Health Check)
app.get('/', (req, res) => {
  logger.info('Root route accessed');
  res.json({ message: 'Notes App Backend is up and running successfully!' });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/notes', noteRoutes);

// Error-handling middleware (after routes, before listen)
app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  const rawStatus =
    err && typeof err.statusCode === 'number'
      ? err.statusCode
      : err && typeof err.status === 'number'
        ? err.status
        : 500;
  const statusCode = rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
  const message = err && err.message ? err.message : 'Internal server error';

  return res.status(statusCode).json({
    success: false,
    message,
  });
});

// Server Listen
app.listen(PORT, () => {
  logger.info(`Server is running smoothly on port ${PORT}`);
});

module.exports = app;
