const request = require('supertest');
const { expect } = require('chai');
const app = require('../server');
const pool = require('../config/db');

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

  // 1. Health Check & Global 404 Error Handler Tests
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
    });
  });

  // 2. Authentication Tests (Signup, Login, Forgot & Reset Password)
  describe('Authentication Endpoints', () => {
    it('POST /api/auth/signup should register a new user', async () => {
      const res = await request(app)
        .post('/api/auth/signup')
        .send(testUser);

      expect(res.status).to.equal(201);
      expect(res.body).to.have.property('success', true);
    });

    it('POST /api/auth/login should authenticate user and return JWT token', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: testUser.email,
          password: testUser.password,
        });

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('token');
      authToken = res.body.token;
    });

    it('POST /api/auth/forgot-password should verify email and return resetToken', async () => {
      const res = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: testUser.email });

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('resetToken');
      resetToken = res.body.resetToken;
    });

    it('POST /api/auth/reset-password should update user password', async () => {
      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({
          resetToken,
          newPassword: updatedPassword,
        });

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('success', true);
    });

    it('POST /api/auth/login should succeed with the new reset password', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: testUser.email,
          password: updatedPassword,
        });

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('token');
      authToken = res.body.token;
    });
  });

  // 3. Notes CRUD Tests (/api/notes)
  describe('Notes CRUD Endpoints (Protected)', () => {
    it('GET /api/notes without token should block unauthorized access', async () => {
      const res = await request(app).get('/api/notes');
      expect(res.status).to.be.oneOf([401, 403]);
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
      const res = await request(app)
        .get('/api/notes')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.notes).to.be.an('array');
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
    });

    it('DELETE /api/notes/:id should delete the test note', async () => {
      const res = await request(app)
        .delete(`/api/notes/${createdNoteId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).to.equal(200);
    });
  });

  // Cleanup: Delete test user and close DB pool
  after(async () => {
    try {
      await pool.query('DELETE FROM users WHERE email = ?', [testUser.email]);
      await pool.end();
    } catch (err) {
      // Ignore cleanup errors
    }
  });
});