const express = require('express');
const cors = require('cors');
require('dotenv').config();
const logger = require('./utils/logger');
const pinoHttp = require('pino-http');
const pool = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const noteRoutes = require('./routes/noteRoutes');
const { notFound, errorHandler } = require('./middleware/errorMiddleware');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(pinoHttp({ logger }));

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

// Start server only if run directly (prevents port conflict during Mocha/Supertest)
if (require.main === module) {
  app.listen(PORT, () => {
    logger.info(`Server is running smoothly on port ${PORT}`);
  });
}

module.exports = app;