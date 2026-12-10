const User = require('../models/userModel');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const logger = require('../utils/logger');
const { sendPasswordResetEmail, isPasswordResetDeliveryConfigured } = require('../utils/mailer');
const { getJwtSecret, hashToken, generateResetTokenId } = require('../utils/security');

const RESET_TOKEN_TTL = '15m';
const RESET_TOKEN_TTL_MINUTES = 15;
const ACCESS_TOKEN_TTL = '1d';

const signup = async (req, res, next) => {
  try {
    const { username, email, password } = req.body;

    if (!username || !email || !password) {
      return res.status(400).json({ success: false, message: 'All fields are required' });
    }

    const existingUser = await User.findByEmail(email);
    if (existingUser) {
      return res.status(400).json({ success: false, message: 'Email is already registered' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const userId = await User.create(username, email, hashedPassword);

    logger.info(`New user registered successfully with ID: ${userId}`);
    res.status(201).json({ success: true, message: 'User registered successfully', userId });
  } catch (error) {
    logger.error({ err: error, msg: 'Signup error' });
    next(error);
  }
};

const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required' });
    }

    const user = await User.findByEmail(email);
    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid email or password' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Invalid email or password' });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, purpose: 'access' },
      getJwtSecret(),
      { expiresIn: ACCESS_TOKEN_TTL }
    );

    logger.info(`User logged in successfully: ${email}`);
    res.status(200).json({
      success: true,
      message: 'Logged in successfully',
      token,
      user: { id: user.id, username: user.username, email: user.email },
    });
  } catch (error) {
    logger.error({ err: error, msg: 'Login error' });
    next(error);
  }
};

const forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ success: false, message: 'Email is required' });
    }

    const genericMessage = 'If an account with that email exists, a password reset link has been sent.';

    // Fail safely without revealing account existence when delivery is not configured.
    if (!isPasswordResetDeliveryConfigured()) {
      logger.warn('Password reset requested but delivery is not configured');
      return res.status(503).json({
        success: false,
        message: 'Unable to process password reset request at this time.',
      });
    }

    const user = await User.findByEmail(email);
    if (!user) {
      return res.status(200).json({ success: true, message: genericMessage });
    }

    const tokenId = generateResetTokenId();
    const resetToken = jwt.sign(
      { id: user.id, email: user.email, purpose: 'password_reset', jti: tokenId },
      getJwtSecret(),
      { expiresIn: RESET_TOKEN_TTL }
    );

    const tokenHash = hashToken(resetToken);

    await User.createPasswordResetToken({
      userId: user.id,
      tokenId,
      tokenHash,
      expiresInMinutes: RESET_TOKEN_TTL_MINUTES,
    });

    try {
      await sendPasswordResetEmail(user.email, resetToken);
    } catch (deliveryError) {
      logger.error({ err: deliveryError, msg: 'Password reset delivery failed' });
      // Invalidate the undelivered token; return generic response to avoid account enumeration/token leakage.
      try {
        await User.invalidatePasswordResetToken(tokenId);
      } catch (invalidateError) {
        logger.error({ err: invalidateError, msg: 'Failed to invalidate undelivered password reset token' });
      }
      return res.status(200).json({
        success: true,
        message: genericMessage,
      });
    }

    logger.info(`Password reset requested for user ID: ${user.id}`);
    res.status(200).json({
      success: true,
      message: genericMessage,
    });
  } catch (error) {
    logger.error({ err: error, msg: 'Forgot password error' });
    next(error);
  }
};

const resetPassword = async (req, res, next) => {
  try {
    const { resetToken, newPassword } = req.body;

    if (!resetToken || !newPassword) {
      return res.status(400).json({ success: false, message: 'Reset token and new password are required' });
    }

    let decoded;
    try {
      decoded = jwt.verify(resetToken, getJwtSecret());
    } catch (err) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset token' });
    }

    if (decoded.purpose !== 'password_reset' || !decoded.jti || !decoded.id) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset token' });
    }

    const tokenHash = hashToken(resetToken);
    const tokenRecord = await User.findValidPasswordResetToken({
      tokenId: decoded.jti,
      tokenHash,
      userId: decoded.id,
    });

    if (!tokenRecord) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset token' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    const result = await User.consumePasswordResetTokenAndUpdatePassword({
      tokenId: decoded.jti,
      tokenHash,
      userId: decoded.id,
      hashedPassword,
    });

    if (!result.consumed) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset token' });
    }

    logger.info(`Password reset successfully for user ID: ${decoded.id}`);
    res.status(200).json({ success: true, message: 'Password updated successfully' });
  } catch (error) {
    logger.error({ err: error, msg: 'Reset password error' });
    next(error);
  }
};

module.exports = { signup, login, forgotPassword, resetPassword };
