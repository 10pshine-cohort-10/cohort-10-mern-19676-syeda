import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api, clearSession, getStoredUser, saveSession, updateStoredUser } from './api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getStoredUser());
  const [loading, setLoading] = useState(false);

  const login = async (email, password) => {
    const data = await api.login({ email, password });
    saveSession(data.token, data.user);
    setUser(data.user);
    return data;
  };

  const signup = async (username, email, password) => {
    return api.signup({ username, email, password });
  };

  const googleLogin = async (profile) => {
    const data = await api.google(profile);
    saveSession(data.token, data.user);
    setUser(data.user);
    return data;
  };

  const updateProfile = (patch) => {
    const next = updateStoredUser(patch);
    if (next) setUser(next);
    return next;
  };

  const logout = () => {
    clearSession();
    setUser(null);
  };

  const value = useMemo(() => ({ user, loading, setLoading, login, signup, googleLogin, updateProfile, logout, isAuthenticated: !!user }), [user, loading]);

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
