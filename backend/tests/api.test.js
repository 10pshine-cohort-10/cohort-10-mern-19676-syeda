const request = require('supertest');
const { expect } = require('chai');
const jwt = require('jsonwebtoken');
const app = require('../server');
const pool = require('../config/db');
const User = require('../models/userModel');
const { clearTestDeliveries, getLastTestResetToken } = require('../utils/mailer');

describe('Notes App Backend API Unit Tests', () => {
  let authToken = '';
  let resetToken = '';
  let createdNoteId = '';

  const testUser = {
    username: `testuser_${Date.now()}`,
    email: `testuser_${Date.now()}@example.com`,
    password: 'Password123!',
  };
  const updatedPassword = 'NewPassword456!';

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_for_unit_tests_only';
    process.env.PASSWORD_RESET_DELIVERY = 'test';
    clearTestDeliveries();
    await User.ensurePasswordResetTable();
  });

  describe('General & Error Handling', () => {
    it('GET / should return server running message', async () => {
      const res = await request(app).get('/');
      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('message');
    });

    it('GET /api/unknown-route should return 404 from Global Error Handler', async () => {
      const res = await request(app).get('/api/unknown-route');
      expect(res.status).to.equal(404);
      expect(res.body).to.have.property('success', false);
      expect(res.body.message).to.include('Route Not Found');
    });

    it('POST /api/auth/login malformed JSON should return 400', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"email":"bad",');

      expect(res.status).to.equal(400);
      expect(res.body).to.have.property('success', false);
    });
  });

  describe('Authentication Endpoints', () => {
    it('POST /api/auth/signup should register a new user', async () => {
      const res = await request(app).post('/api/auth/signup').send(testUser);

      expect(res.status).to.equal(201);
      expect(res.body).to.have.property('success', true);
      expect(res.body).to.have.property('userId');
    });

    it('POST /api/auth/login should authenticate user and return JWT access token', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: testUser.email,
        password: testUser.password,
      });

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('token');
      expect(res.body).to.not.have.property('resetToken');
      authToken = res.body.token;

      const decoded = jwt.verify(authToken, process.env.JWT_SECRET);
      expect(decoded).to.have.property('purpose', 'access');
    });

    it('POST /api/auth/forgot-password should return generic response for existing email and not expose token', async () => {
      const res = await request(app).post('/api/auth/forgot-password').send({ email: testUser.email });

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('success', true);
      expect(res.body).to.not.have.property('resetToken');
      expect(res.body.message).to.equal('If an account with that email exists, a password reset link has been sent.');

      resetToken = getLastTestResetToken(testUser.email);
      expect(resetToken).to.be.a('string').and.not.empty;
    });

    it('POST /api/auth/forgot-password should return same generic response for non-existing email', async () => {
      const res = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: `missing_${Date.now()}@example.com` });

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('success', true);
      expect(res.body).to.not.have.property('resetToken');
      expect(res.body.message).to.equal('If an account with that email exists, a password reset link has been sent.');
    });

    it('POST /api/auth/reset-password should reject invalid reset token', async () => {
      const res = await request(app).post('/api/auth/reset-password').send({
        resetToken: 'not-a-valid-token',
        newPassword: updatedPassword,
      });

      expect(res.status).to.equal(400);
      expect(res.body).to.have.property('success', false);
    });

    it('POST /api/auth/reset-password should update user password with valid reset token', async () => {
      const res = await request(app).post('/api/auth/reset-password').send({
        resetToken,
        newPassword: updatedPassword,
      });

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('success', true);
    });

    it('POST /api/auth/reset-password should reject reused reset token (single-use)', async () => {
      const res = await request(app).post('/api/auth/reset-password').send({
        resetToken,
        newPassword: 'AnotherPassword789!',
      });

      expect(res.status).to.equal(400);
      expect(res.body).to.have.property('success', false);
      expect(res.body.message).to.include('Invalid or expired');
    });

    it('POST /api/auth/reset-password should reject expired reset token', async () => {
      const expiredToken = jwt.sign(
        { id: 999999, email: testUser.email, purpose: 'password_reset', jti: `expired_${Date.now()}` },
        process.env.JWT_SECRET,
        { expiresIn: -10 }
      );

      const res = await request(app).post('/api/auth/reset-password').send({
        resetToken: expiredToken,
        newPassword: 'ExpiredResetPass123!',
      });

      expect(res.status).to.equal(400);
      expect(res.body).to.have.property('success', false);
    });

    it('POST /api/auth/login should succeed with the new reset password', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: testUser.email,
        password: updatedPassword,
      });

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('token');
      authToken = res.body.token;
    });
  });

  describe('Notes CRUD Endpoints (Protected)', () => {
    it('GET /api/notes without token should block unauthorized access', async () => {
      const res = await request(app).get('/api/notes');
      expect(res.status).to.be.oneOf([401, 403]);
      expect(res.body).to.have.property('success', false);
    });

    it('GET /api/notes with invalid token should return 403', async () => {
      const res = await request(app)
        .get('/api/notes')
        .set('Authorization', 'Bearer invalid.token.value');

      expect(res.status).to.equal(403);
      expect(res.body).to.have.property('success', false);
    });

    it('GET /api/notes with expired access token should return 403', async () => {
      const expiredAccessToken = jwt.sign(
        { id: 1, email: testUser.email, purpose: 'access' },
        process.env.JWT_SECRET,
        { expiresIn: -10 }
      );

      const res = await request(app)
        .get('/api/notes')
        .set('Authorization', `Bearer ${expiredAccessToken}`);

      expect(res.status).to.equal(403);
      expect(res.body).to.have.property('success', false);
    });

    it('GET /api/notes with password reset token should be forbidden', async () => {
      // Request a fresh reset token for the existing test user (delivery captured in test mode)
      const forgotRes = await request(app).post('/api/auth/forgot-password').send({ email: testUser.email });
      expect(forgotRes.status).to.equal(200);
      const freshResetToken = getLastTestResetToken(testUser.email);
      expect(freshResetToken).to.be.a('string').and.not.empty;

      const res = await request(app)
        .get('/api/notes')
        .set('Authorization', `Bearer ${freshResetToken}`);

      expect(res.status).to.equal(403);
      expect(res.body).to.have.property('success', false);
    });

    it('POST /api/notes should create a new note', async () => {
      const res = await request(app)
        .post('/api/notes')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          title: 'Automated Test Note',
          content: 'Testing CRUD creation via Mocha and Supertest',
        });

      expect(res.status).to.equal(201);
      createdNoteId = res.body.note.id;
      expect(createdNoteId).to.exist;
    });

    it('GET /api/notes should fetch all notes for the logged-in user', async () => {
      const res = await request(app).get('/api/notes').set('Authorization', `Bearer ${authToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.notes).to.be.an('array');
      expect(res.body.notes.some((n) => n.id === createdNoteId)).to.equal(true);
    });

    it('PUT /api/notes/:id should update the created note', async () => {
      const res = await request(app)
        .put(`/api/notes/${createdNoteId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          title: 'Updated Test Note',
          content: 'Updated content from unit test',
        });

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('success', true);
    });

    it('DELETE /api/notes/:id should delete the test note', async () => {
      const res = await request(app)
        .delete(`/api/notes/${createdNoteId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('success', true);
    });
  });

  // Cleanup: Delete test user and close DB pool (always close pool)
  after(async () => {
    let cleanupError;
    try {
      await pool.query('DELETE FROM users WHERE email = ?', [testUser.email]);
    } catch (err) {
      cleanupError = err;
      // Preserve cleanup error but still attempt to close pool.
      console.error('Test cleanup failed (delete test user):', err.message);
    } finally {
      try {
        await pool.end();
      } catch (poolErr) {
        if (!cleanupError) cleanupError = poolErr;
        console.error('Test cleanup failed (close DB pool):', poolErr.message);
      }
    }

    if (cleanupError) {
      throw cleanupError;
    }
  });
});
