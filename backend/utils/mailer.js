const deliveries = new Map();

function isTestDeliveryEnabled() {
  return process.env.PASSWORD_RESET_DELIVERY === 'test' && process.env.NODE_ENV === 'test';
}

function isSmtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_PORT && process.env.SMTP_FROM);
}

function isPasswordResetDeliveryConfigured() {
  // Real SMTP transport is intentionally not wired in this codebase.
  // Only explicit test-mode delivery is considered configured.
  return isTestDeliveryEnabled();
}

async function sendPasswordResetEmail(to, resetToken) {
  if (isTestDeliveryEnabled()) {
    deliveries.set(String(to).toLowerCase(), { token: resetToken, sentAt: Date.now() });
    return { delivered: true, mode: 'test' };
  }

  if (!isSmtpConfigured()) {
    const err = new Error('Password reset email delivery is not configured');
    err.statusCode = 503;
    err.expose = false;
    throw err;
  }

  // SMTP transport is intentionally not wired to avoid adding unvetted dependencies.
  // Configure a real transport before enabling non-test delivery.
  const err = new Error('Password reset email delivery is not configured');
  err.statusCode = 503;
  err.expose = false;
  throw err;
}

function getLastTestResetToken(email) {
  const entry = deliveries.get(String(email).toLowerCase());
  return entry ? entry.token : null;
}

function clearTestDeliveries() {
  deliveries.clear();
}

module.exports = {
  sendPasswordResetEmail,
  getLastTestResetToken,
  clearTestDeliveries,
  isPasswordResetDeliveryConfigured,
};
