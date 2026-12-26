const express = require('express');
const cors = require('cors');
require('dotenv').config();
const logger = require('./utils/logger');
const pinoHttp = require('pino-http');
const pool = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const noteRoutes = require('./routes/noteRoutes');
const { notFound, errorHandler } = require('./middleware/errorMiddleware');
const { validateJwtSecret } = require('./utils/security');
const { isPasswordResetDeliveryConfigured } = require('./utils/mailer');
const User = require('./models/userModel');

const app = express();
const PORT = process.env.PORT || 5000;

function validateRuntimeConfig() {
  validateJwtSecret();
  if (!isPasswordResetDeliveryConfigured()) {
    logger.warn('Password reset delivery is not configured; forgot-password requests will fail safely with 503.');
  }
}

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

// Health Check Route
app.get('/', (req, res) => {
  logger.info('Root route accessed');
  res.json({ message: 'Notes App Backend is up and running successfully!' });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/notes', noteRoutes);

// Error Handling Middlewares (Always after routes)
app.use(notFound);
app.use(errorHandler);

async function startServer() {
  validateRuntimeConfig();
  await User.ensurePasswordResetTable();
  return app.listen(PORT, () => {
    logger.info(`Server is running smoothly on port ${PORT}`);
  });
}

// Start server only if run directly (prevents port conflict during Mocha/Supertest)
if (require.main === module) {
  startServer().catch((error) => {
    logger.fatal({ err: error, msg: 'Failed to start server' });
    process.exit(1);
  });
}

module.exports = app;
module.exports.startServer = startServer;
module.exports.validateRuntimeConfig = validateRuntimeConfig;
