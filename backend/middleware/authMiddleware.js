const jwt = require('jsonwebtoken');
const logger = require('../utils/logger');
const { getJwtSecret } = require('../utils/security');

const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Access denied. No token provided.' });
  }

  const token = authHeader.split(' ')[1];

  let secret;
  try {
    secret = getJwtSecret();
  } catch (error) {
    logger.error(`JWT secret configuration error: ${error.message}`);
    return res.status(500).json({ success: false, message: 'Server configuration error' });
  }

  try {
    const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });

    if (!decoded || decoded.purpose !== 'access' || !decoded.id) {
      return res.status(403).json({ success: false, message: 'Invalid or expired token.' });
    }

    req.user = decoded;
    return next();
  } catch (error) {
    logger.warn(`Auth middleware error: ${error.message}`);
    return res.status(403).json({ success: false, message: 'Invalid or expired token.' });
  }
};

module.exports = verifyToken;
