const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('../utils/security');

const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Access denied. No token provided.' });
  }

  const token = authHeader.split(' ')[1];

  let decoded;
  try {
    decoded = jwt.verify(token, getJwtSecret());
  } catch (error) {
    return res.status(403).json({ success: false, message: 'Invalid or expired token.' });
  }

  if (!decoded || decoded.purpose !== 'access' || !decoded.id) {
    return res.status(403).json({ success: false, message: 'Invalid or expired token.' });
  }

  req.user = decoded;
  next();
};

module.exports = verifyToken;
