const User = require('../models/userModel');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const logger = require('../utils/logger');

const JWT_SECRET = process.env.JWT_SECRET || 'secret_key_notes_app';

// Signup Controller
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
        logger.error(`Signup error: ${error.message}`);
        next(error);
    }
};

// Login Controller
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

        const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, {
            expiresIn: '1d'
        });

        logger.info(`User logged in successfully: ${email}`);
        res.status(200).json({
            success: true,
            message: 'Logged in successfully',
            token,
            user: { id: user.id, username: user.username, email: user.email }
        });
    } catch (error) {
        logger.error(`Login error: ${error.message}`);
        next(error);
    }
};

// Forgot Password Controller
const forgotPassword = async (req, res, next) => {
    try {
        const { email } = req.body;

        if (!email) {
            return res.status(400).json({ success: false, message: 'Email is required' });
        }

        const user = await User.findByEmail(email);
        if (!user) {
            return res.status(404).json({ success: false, message: 'No account found with this email' });
        }

        // Generate a 15-minute password reset token
        const resetToken = jwt.sign(
            { id: user.id, email: user.email, purpose: 'password_reset' },
            JWT_SECRET,
            { expiresIn: '15m' }
        );

        logger.info(`Password reset token generated for: ${email}`);
        res.status(200).json({
            success: true,
            message: 'Email verified. Proceed to reset your password.',
            resetToken
        });
    } catch (error) {
        logger.error(`Forgot password error: ${error.message}`);
        next(error);
    }
};

// Reset Password Controller
const resetPassword = async (req, res, next) => {
    try {
        const { resetToken, newPassword } = req.body;

        if (!resetToken || !newPassword) {
            return res.status(400).json({ success: false, message: 'Reset token and new password are required' });
        }

        let decoded;
        try {
            decoded = jwt.verify(resetToken, JWT_SECRET);
        } catch (err) {
            return res.status(400).json({ success: false, message: 'Invalid or expired reset token' });
        }

        if (decoded.purpose !== 'password_reset') {
            return res.status(400).json({ success: false, message: 'Invalid reset token purpose' });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(newPassword, salt);

        await User.updatePassword(decoded.email, hashedPassword);

        logger.info(`Password reset successfully for: ${decoded.email}`);
        res.status(200).json({ success: true, message: 'Password updated successfully' });
    } catch (error) {
        logger.error(`Reset password error: ${error.message}`);
        next(error);
    }
};

module.exports = { signup, login, forgotPassword, resetPassword };