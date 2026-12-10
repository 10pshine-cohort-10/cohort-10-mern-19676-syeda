const crypto = require('crypto');

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (typeof secret !== 'string' || secret.trim() === '') {
    throw new Error('JWT_SECRET environment variable is required');
  }
  return secret;
}

function validateJwtSecret() {
  getJwtSecret();
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function generateResetTokenId() {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return crypto.randomBytes(32).toString('hex');
}

module.exports = {
  getJwtSecret,
  validateJwtSecret,
  hashToken,
  generateResetTokenId,
};
