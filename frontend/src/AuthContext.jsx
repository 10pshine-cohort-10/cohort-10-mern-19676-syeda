import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, clearSession, getStoredUser, saveSession, updateStoredUser } from './api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getStoredUser());
  const [loading, setLoading] = useState(false);

  const login = useCallback(async (email, password) => {
    const data = await api.login({ email, password });
    saveSession(data.token, data.user);
    setUser(data.user);
    return data;
  }, []);

  const signup = useCallback(async (username, email, password) => {
    const data = await api.signup({ username, email, password });
    if (data?.token && data?.user) {
      saveSession(data.token, data.user);
      setUser(data.user);
    }
    return data;
  }, []);

  const googleLogin = useCallback(async (profile) => {
    const data = await api.google(profile);
    saveSession(data.token, data.user);
    setUser(data.user);
    return data;
  }, []);

  const updateProfile = useCallback(async (patch) => {
    const next = await updateStoredUser(patch);
    if (next) setUser(next);
    return next;
  }, []);

  const logout = useCallback(() => {
    try {
      clearSession();
    } finally {
      setUser(null);
    }
  }, []);

  const value = useMemo(
    () => ({ user, loading, setLoading, login, signup, googleLogin, updateProfile, logout, isAuthenticated: !!user }),
    [user, loading, login, signup, googleLogin, updateProfile, logout],
  );

  useEffect(() => {
    if (!user) clearSession();
  }, [user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
