const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const SESSION_KEY = 'cloudnotes_session';
const USERS_KEY = 'cloudnotes_users';
const LEGACY_TOKEN = 'notesly_token';
const LEGACY_USER = 'notesly_user';

function safeJSONParse(text) {
  try { return { ok: true, value: JSON.parse(text) }; } catch { return { ok: false, value: null }; }
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function uid() {
  return `local_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function loadUsers() {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    const users = raw ? JSON.parse(raw) : [];
    return Array.isArray(users) ? users : [];
  } catch {
    return [];
  }
}

function saveUsers(users) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

function makeToken() {
  return `cn_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

export function getStoredSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.user && parsed.token) return parsed;
    }
  } catch { /* ignore */ }
  // legacy migration
  const token = localStorage.getItem(LEGACY_TOKEN);
  const rawUser = localStorage.getItem(LEGACY_USER);
  if (token && rawUser) {
    try {
      const user = JSON.parse(rawUser);
      const session = { token, user };
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      return session;
    } catch { /* ignore */ }
  }
  return null;
}

export function getStoredUser() {
  return getStoredSession()?.user || null;
}

export function saveSession(token, user) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ token, user }));
  localStorage.setItem(LEGACY_TOKEN, token);
  localStorage.setItem(LEGACY_USER, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(LEGACY_TOKEN);
  localStorage.removeItem(LEGACY_USER);
}

function getToken() {
  return getStoredSession()?.token || localStorage.getItem(LEGACY_TOKEN);
}

async function request(path, { method = 'GET', body, auth = false } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    const error = new Error('Unable to connect to the server. Check your connection or try again in a moment.');
    error.code = 'NETWORK_ERROR';
    error.cause = err;
    throw error;
  }

  const contentType = res.headers.get('content-type') || '';
  const raw = await res.text();
  let data = {};
  if (raw) {
    if (contentType.includes('application/json')) {
      const parsed = safeJSONParse(raw);
      if (!parsed.ok) {
        throw new Error(`Server returned invalid JSON (status ${res.status}).`);
      }
      data = parsed.value;
    } else {
      const parsed = safeJSONParse(raw);
      data = parsed.ok ? parsed.value : { message: raw.slice(0, 180) };
    }
  }

  if (!res.ok) {
    const message =
      (data && (data.message || data.error || data.detail)) ||
      (res.status === 401 ? 'Invalid email or password.' :
       res.status === 409 ? 'An account with this email already exists.' :
       res.status === 400 ? 'Please check your details and try again.' :
       res.status === 404 ? 'The requested service was not found.' :
       res.status >= 500 ? 'The server is having trouble right now. Please try again shortly.' :
       `Request failed (status ${res.status}).`);
    const error = new Error(message);
    error.status = res.status;
    error.data = data;
    throw error;
  }

  return data;
}

function localSignup({ username, email, password }) {
  const normalizedEmail = normalizeEmail(email);
  const name = String(username || '').trim();
  if (!name) throw new Error('Full name is required.');
  if (!normalizedEmail) throw new Error('Email address is required.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) throw new Error('Enter a valid email address.');
  if (String(password || '').length < 8) throw new Error('Password must be at least 8 characters.');
  const users = loadUsers();
  const exists = users.find((u) => normalizeEmail(u.email) === normalizedEmail);
  if (exists) throw new Error('An account with this email already exists.');
  const user = { id: uid(), username: name, email: normalizedEmail, password: String(password), provider: 'local', createdAt: new Date().toISOString() };
  users.push(user);
  saveUsers(users);
  const sessionUser = { id: user.id, username: user.username, email: user.email, provider: user.provider };
  const token = makeToken();
  saveSession(token, sessionUser);
  return { token, user: sessionUser, local: true };
}

function localLogin({ email, password }) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) throw new Error('Email address is required.');
  if (!String(password || '')) throw new Error('Password is required.');
  const users = loadUsers();
  const user = users.find((u) => normalizeEmail(u.email) === normalizedEmail);
  if (!user || String(user.password) !== String(password)) {
    throw new Error('Invalid email or password.');
  }
  const sessionUser = { id: user.id, username: user.username, email: user.email, provider: user.provider || 'local', avatar: user.avatar || '', bio: user.bio || '' };
  const token = makeToken();
  saveSession(token, sessionUser);
  return { token, user: sessionUser, local: true };
}

function nameFromEmail(email) {
  const local = normalizeEmail(email).split('@')[0] || 'Google User';
  const name = local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
  return name || 'Google User';
}

function localGoogleAuth({ email, name } = {}) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) throw new Error('Choose the Google account email you want to sign in with.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) throw new Error('Enter a valid Google account email.');

  const users = loadUsers();
  let user = users.find((u) => normalizeEmail(u.email) === normalizedEmail);
  if (!user) {
    user = {
      id: uid(),
      username: String(name || '').trim() || nameFromEmail(normalizedEmail),
      email: normalizedEmail,
      password: makeToken(),
      provider: 'google',
      createdAt: new Date().toISOString(),
    };
    users.push(user);
    saveUsers(users);
  }
  const sessionUser = { id: user.id, username: user.username, email: user.email, provider: user.provider || 'google', avatar: user.avatar || '', bio: user.bio || '' };
  const token = makeToken();
  saveSession(token, sessionUser);
  return { token, user: sessionUser, local: true };
}

export function updateStoredUser(patch) {
  const session = getStoredSession();
  if (!session) return null;
  const nextUser = { ...session.user, ...patch };
  saveSession(session.token, nextUser);
  const users = loadUsers();
  const idx = users.findIndex((u) => normalizeEmail(u.email) === normalizeEmail(nextUser.email) || u.id === nextUser.id);
  if (idx >= 0) {
    users[idx] = { ...users[idx], ...patch, username: nextUser.username, email: normalizeEmail(nextUser.email), avatar: nextUser.avatar || '', bio: nextUser.bio || '' };
    if (patch.newPassword) users[idx].password = String(patch.newPassword);
    saveUsers(users);
  }
  return nextUser;
}

async function withLocalFallback(apiCall, localCall) {
  try {
    return await apiCall();
  } catch (err) {
    if (err && (err.code === 'NETWORK_ERROR' || err.status === 404 || err.status >= 500)) {
      return localCall();
    }
    throw err;
  }
}

export const api = {
  signup: (payload) => withLocalFallback(
    () => request('/api/auth/signup', { method: 'POST', body: { ...payload, email: normalizeEmail(payload.email), username: String(payload.username || '').trim() } }),
    () => localSignup(payload)
  ),
  login: (payload) => withLocalFallback(
    () => request('/api/auth/login', { method: 'POST', body: { ...payload, email: normalizeEmail(payload.email) } }),
    () => localLogin(payload)
  ),
  google: (profile) => localGoogleAuth(profile),
  forgotPassword: (payload) => withLocalFallback(
    () => request('/api/auth/forgot-password', { method: 'POST', body: { ...payload, email: normalizeEmail(payload.email) } }),
    () => {
      const email = normalizeEmail(payload.email);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
      const users = loadUsers();
      const user = users.find((u) => normalizeEmail(u.email) === email);
      if (user) {
        const resetToken = makeToken();
        user.resetToken = resetToken;
        user.resetTokenExpires = Date.now() + 1000 * 60 * 30;
        saveUsers(users);
        return { message: `Reset token (local demo): ${resetToken}`, resetToken, local: true };
      }
      return { message: 'If an account exists for this email, a reset link has been sent.' };
    }
  ),
  resetPassword: (payload) => withLocalFallback(
    () => request('/api/auth/reset-password', { method: 'POST', body: payload }),
    () => {
      const token = String(payload.resetToken || '').trim();
      const newPassword = String(payload.newPassword || '');
      if (!token) throw new Error('Reset token is required.');
      if (newPassword.length < 8) throw new Error('Password must be at least 8 characters.');
      const users = loadUsers();
      const user = users.find((u) => u.resetToken === token && Number(u.resetTokenExpires) > Date.now());
      if (!user) throw new Error('This reset token is invalid or has expired.');
      user.password = newPassword;
      delete user.resetToken;
      delete user.resetTokenExpires;
      saveUsers(users);
      return { message: 'Password updated. You can now sign in.' };
    }
  ),
  getNotes: () => request('/api/notes', { auth: true }),
  createNote: (payload) => request('/api/notes', { method: 'POST', body: payload, auth: true }),
  updateNote: (id, payload) => request(`/api/notes/${id}`, { method: 'PUT', body: payload, auth: true }),
  deleteNote: (id) => request(`/api/notes/${id}`, { method: 'DELETE', auth: true }),
};
