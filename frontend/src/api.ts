const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const SESSION_KEY = 'cloudnotes_session';
const USERS_KEY = 'cloudnotes_users';
const LEGACY_TOKEN = 'notesly_token';
const LEGACY_USER = 'notesly_user';
const PROFILE_FIELDS = ['username', 'email', 'bio', 'avatar'] as const;

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  provider?: string;
  avatar?: string;
  bio?: string;
  createdAt?: string;
  [key: string]: unknown;
}

export interface StoredSession {
  token: string;
  user: AuthUser;
}

export interface AuthResult extends StoredSession {
  local?: boolean;
}

export interface SignupPayload {
  username: string;
  email: string;
  password: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface GoogleProfile {
  email: string;
  name?: string;
  verified?: boolean;
}

export interface MessageResult {
  message?: string;
  resetToken?: string;
  local?: boolean;
}

export interface NoteRecord {
  id: string;
  title?: string;
  content?: string;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

export interface NoteResponse {
  note?: NoteRecord;
  noteId?: string;
  [key: string]: unknown;
}

export interface NotesResponse {
  notes?: NoteRecord[];
  [key: string]: unknown;
}

export interface ProfilePatch {
  username?: string;
  email?: string;
  bio?: string;
  avatar?: string;
  newPassword?: string;
}

interface LocalUser extends AuthUser {
  password?: string;
  passwordHash?: string;
  salt?: string;
  resetToken?: string;
  resetTokenExpires?: number;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  auth?: boolean;
}

interface RequestError extends Error {
  code?: string;
  status?: number;
  data?: unknown;
  cause?: unknown;
}

type ParseResult = { ok: true; value: unknown } | { ok: false; value: null };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeJSONParse(text: string): ParseResult {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, value: null };
  }
}

function safeGetItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemoveItem(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

function normalizeEmail(email: unknown): string {
  return String(email || '').trim().toLowerCase();
}

function uid(): string {
  return `local_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function makeToken(): string {
  return `cn_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

function makeSalt(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.getRandomValues) {
    const bytes = new Uint8Array(16);
    cryptoApi.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const value = `${salt}:${password}`;
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.subtle) {
    const digest = await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i);
    hash |= 0;
  }
  return `fallback_${(hash >>> 0).toString(16)}`;
}

function loadUsers(): LocalUser[] {
  const raw = safeGetItem(USERS_KEY);
  if (!raw) return [];
  const parsed = safeJSONParse(raw);
  if (!parsed.ok || !Array.isArray(parsed.value)) return [];
  return parsed.value.filter((item): item is LocalUser => isRecord(item) && typeof item.email === 'string');
}

function saveUsers(users: LocalUser[]): void {
  safeSetItem(USERS_KEY, JSON.stringify(users));
}

export function getStoredSession(): StoredSession | null {
  const raw = safeGetItem(SESSION_KEY);
  if (raw) {
    const parsed = safeJSONParse(raw);
    if (parsed.ok && isRecord(parsed.value) && isRecord(parsed.value.user) && typeof parsed.value.token === 'string') {
      return { token: parsed.value.token, user: parsed.value.user as AuthUser };
    }
  }

  const token = safeGetItem(LEGACY_TOKEN);
  const rawUser = safeGetItem(LEGACY_USER);
  if (token && rawUser) {
    const parsed = safeJSONParse(rawUser);
    if (parsed.ok && isRecord(parsed.value)) {
      const session: StoredSession = { token, user: parsed.value as AuthUser };
      saveSession(token, session.user);
      return session;
    }
  }
  return null;
}

export function getStoredUser(): AuthUser | null {
  return getStoredSession()?.user || null;
}

export function saveSession(token: string, user: AuthUser): void {
  safeSetItem(SESSION_KEY, JSON.stringify({ token, user }));
  safeSetItem(LEGACY_TOKEN, token);
  safeSetItem(LEGACY_USER, JSON.stringify(user));
}

export function clearSession(): void {
  safeRemoveItem(SESSION_KEY);
  safeRemoveItem(LEGACY_TOKEN);
  safeRemoveItem(LEGACY_USER);
}

function getToken(): string | null {
  return getStoredSession()?.token || safeGetItem(LEGACY_TOKEN);
}

function extractMessage(data: unknown): string | null {
  if (!isRecord(data)) return null;
  const value = data.message || data.error || data.detail;
  return typeof value === 'string' && value ? value : null;
}

async function request<T = Record<string, unknown>>(path: string, { method = 'GET', body, auth = false }: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    const error = new Error('Unable to connect to the server. Check your connection or try again in a moment.') as RequestError;
    error.code = 'NETWORK_ERROR';
    error.cause = err;
    throw error;
  }

  const contentType = res.headers.get('content-type') || '';
  const raw = await res.text();
  let data: unknown = {};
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
      extractMessage(data) ||
      (res.status === 401 ? 'Invalid email or password.' :
       res.status === 409 ? 'An account with this email already exists.' :
       res.status === 400 ? 'Please check your details and try again.' :
       res.status === 404 ? 'The requested service was not found.' :
       res.status >= 500 ? 'The server is having trouble right now. Please try again shortly.' :
       `Request failed (status ${res.status}).`);
    const error = new Error(message) as RequestError;
    error.status = res.status;
    error.data = data;
    throw error;
  }

  return data as T;
}

async function localSignup({ username, email, password }: SignupPayload): Promise<AuthResult> {
  const normalizedEmail = normalizeEmail(email);
  const name = String(username || '').trim();
  if (!name) throw new Error('Full name is required.');
  if (!normalizedEmail) throw new Error('Email address is required.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) throw new Error('Enter a valid email address.');
  if (String(password || '').length < 8) throw new Error('Password must be at least 8 characters.');
  const users = loadUsers();
  if (users.some((user) => normalizeEmail(user.email) === normalizedEmail)) {
    throw new Error('An account with this email already exists.');
  }
  const salt = makeSalt();
  const passwordHash = await hashPassword(String(password), salt);
  const user: LocalUser = {
    id: uid(),
    username: name,
    email: normalizedEmail,
    passwordHash,
    salt,
    provider: 'local',
    createdAt: new Date().toISOString(),
  };
  users.push(user);
  saveUsers(users);
  const sessionUser: AuthUser = { id: user.id, username: user.username, email: user.email, provider: user.provider };
  const token = makeToken();
  saveSession(token, sessionUser);
  return { token, user: sessionUser, local: true };
}

async function localLogin({ email, password }: LoginPayload): Promise<AuthResult> {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) throw new Error('Email address is required.');
  if (!String(password || '')) throw new Error('Password is required.');
  const users = loadUsers();
  const user = users.find((item) => normalizeEmail(item.email) === normalizedEmail);
  if (!user) throw new Error('Invalid email or password.');

  if (user.passwordHash) {
    const hash = await hashPassword(String(password), String(user.salt || ''));
    if (hash !== user.passwordHash) throw new Error('Invalid email or password.');
  } else if (user.password) {
    if (String(user.password) !== String(password)) throw new Error('Invalid email or password.');
    user.salt = makeSalt();
    user.passwordHash = await hashPassword(String(password), user.salt);
    delete user.password;
    saveUsers(users);
  } else {
    throw new Error('Invalid email or password.');
  }

  const sessionUser: AuthUser = { id: user.id, username: user.username, email: user.email, provider: user.provider || 'local', avatar: user.avatar || '', bio: user.bio || '' };
  const token = makeToken();
  saveSession(token, sessionUser);
  return { token, user: sessionUser, local: true };
}

function nameFromEmail(email: string): string {
  const local = normalizeEmail(email).split('@')[0] || 'Google User';
  const name = local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
  return name || 'Google User';
}

function localGoogleAuth({ email, name, verified }: GoogleProfile): AuthResult {
  const normalizedEmail = normalizeEmail(email);
  if (verified === false) throw new Error('Please verify your Google account before continuing.');
  if (!normalizedEmail) throw new Error('Choose the Google account email you want to sign in with.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) throw new Error('Enter a valid Google account email.');

  const users = loadUsers();
  const existing = users.find((user) => normalizeEmail(user.email) === normalizedEmail);
  if (existing && (existing.provider || 'local') !== 'google') {
    throw new Error('An account with this email already exists. Sign in with your email and password.');
  }

  let user = existing;
  if (!user) {
    user = {
      id: uid(),
      username: String(name || '').trim() || nameFromEmail(normalizedEmail),
      email: normalizedEmail,
      provider: 'google',
      createdAt: new Date().toISOString(),
    };
    users.push(user);
    saveUsers(users);
  }
  const sessionUser: AuthUser = { id: user.id, username: user.username, email: user.email, provider: user.provider || 'google', avatar: user.avatar || '', bio: user.bio || '' };
  const token = makeToken();
  saveSession(token, sessionUser);
  return { token, user: sessionUser, local: true };
}

export async function updateStoredUser(patch: ProfilePatch): Promise<AuthUser | null> {
  const session = getStoredSession();
  if (!session) return null;

  const safePatch: ProfilePatch = {};
  for (const field of PROFILE_FIELDS) {
    const value = patch[field];
    if (value !== undefined) safePatch[field] = field === 'email' ? normalizeEmail(value) : value;
  }

  const nextUser: AuthUser = { ...session.user };
  for (const field of PROFILE_FIELDS) {
    const value = safePatch[field];
    if (value !== undefined) nextUser[field] = value;
  }

  const users = loadUsers();
  const originalEmail = normalizeEmail(session.user.email);
  const idx = nextUser.id
    ? users.findIndex((user) => user.id === nextUser.id)
    : users.findIndex((user) => normalizeEmail(user.email) === originalEmail);

  if (safePatch.email) {
    const conflict = users.find((user) => normalizeEmail(user.email) === safePatch.email && (nextUser.id ? user.id !== nextUser.id : normalizeEmail(user.email) !== originalEmail));
    if (conflict) throw new Error('An account with this email already exists.');
  }

  if (idx >= 0) {
    const record: LocalUser = { ...users[idx] };
    for (const field of PROFILE_FIELDS) {
      const value = safePatch[field];
      if (value !== undefined) record[field] = value;
    }
    if (patch.newPassword) {
      if (String(patch.newPassword).length < 8) throw new Error('Password must be at least 8 characters.');
      record.salt = makeSalt();
      record.passwordHash = await hashPassword(String(patch.newPassword), record.salt);
      delete record.password;
    }
    users[idx] = record;
    saveUsers(users);
    nextUser.email = record.email;
    nextUser.username = record.username;
    nextUser.bio = record.bio || '';
    nextUser.avatar = record.avatar || '';
  }

  saveSession(session.token, nextUser);
  return nextUser;
}

async function withLocalFallback<T>(apiCall: () => Promise<T>, localCall: () => T | Promise<T>): Promise<T> {
  try {
    return await apiCall();
  } catch (err) {
    const error = err as RequestError;
    if (error && (error.code === 'NETWORK_ERROR' || error.status === 404 || (typeof error.status === 'number' && error.status >= 500))) {
      return await localCall();
    }
    throw err;
  }
}

export const api = {
  signup: (payload: SignupPayload) => withLocalFallback<AuthResult>(
    () => request<AuthResult>('/api/auth/signup', { method: 'POST', body: { ...payload, email: normalizeEmail(payload.email), username: String(payload.username || '').trim() } }),
    () => localSignup(payload),
  ),
  login: (payload: LoginPayload) => withLocalFallback<AuthResult>(
    () => request<AuthResult>('/api/auth/login', { method: 'POST', body: { ...payload, email: normalizeEmail(payload.email) } }),
    () => localLogin(payload),
  ),
  google: (profile: GoogleProfile): Promise<AuthResult> => Promise.resolve(localGoogleAuth(profile)),
  forgotPassword: (payload: { email: string }) => withLocalFallback<MessageResult>(
    () => request<MessageResult>('/api/auth/forgot-password', { method: 'POST', body: { ...payload, email: normalizeEmail(payload.email) } }),
    () => {
      const email = normalizeEmail(payload.email);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
      const users = loadUsers();
      const user = users.find((item) => normalizeEmail(item.email) === email);
      if (user) {
        const resetToken = makeToken();
        user.resetToken = resetToken;
        user.resetTokenExpires = Date.now() + 1000 * 60 * 30;
        saveUsers(users);
        return { message: `Reset token (local demo): ${resetToken}`, resetToken, local: true };
      }
      return { message: 'If an account exists for this email, a reset link has been sent.' };
    },
  ),
  resetPassword: (payload: { resetToken: string; newPassword: string }) => withLocalFallback<MessageResult>(
    () => request<MessageResult>('/api/auth/reset-password', { method: 'POST', body: payload }),
    async () => {
      const token = String(payload.resetToken || '').trim();
      const newPassword = String(payload.newPassword || '');
      if (!token) throw new Error('Reset token is required.');
      if (newPassword.length < 8) throw new Error('Password must be at least 8 characters.');
      const users = loadUsers();
      const user = users.find((item) => item.resetToken === token && Number(item.resetTokenExpires) > Date.now());
      if (!user) throw new Error('This reset token is invalid or has expired.');
      user.salt = makeSalt();
      user.passwordHash = await hashPassword(newPassword, user.salt);
      delete user.password;
      delete user.resetToken;
      delete user.resetTokenExpires;
      saveUsers(users);
      return { message: 'Password updated. You can now sign in.' };
    },
  ),
  getNotes: () => request<NotesResponse>('/api/notes', { auth: true }),
  createNote: (payload: Record<string, unknown>) => request<NoteResponse>('/api/notes', { method: 'POST', body: payload, auth: true }),
  updateNote: (id: string, payload: Record<string, unknown>) => request<NoteResponse>(`/api/notes/${id}`, { method: 'PUT', body: payload, auth: true }),
  deleteNote: (id: string) => request<Record<string, unknown>>(`/api/notes/${id}`, { method: 'DELETE', auth: true }),
};
