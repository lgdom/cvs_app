import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch, getToken, setToken } from '../lib/api';

export interface User {
  id: number;
  email: string;
  full_name: string;
  agent_code: string;
  branch: string;
  timezone: string;
  can_sync_erp?: boolean;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  isOnline: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: {
    email: string;
    password: string;
    full_name: string;
    agent_code: string;
    branch: string;
  }) => Promise<void>;
  updateProfile: (data: Partial<User>) => Promise<void>;
  logout: () => void;
}

const USER_CACHE_KEY = 'cvs_v2_user_cache';
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(() => {
    try {
      const raw = localStorage.getItem(USER_CACHE_KEY);
      return raw ? (JSON.parse(raw) as User) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState<boolean>(!!getToken());
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onUnauth = () => {
      setUser(null);
      localStorage.removeItem(USER_CACHE_KEY);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('cvs:unauthorized', onUnauth);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('cvs:unauthorized', onUnauth);
    };
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    apiFetch<User>('/api/auth/me', {}, { retries: 1, timeoutMs: 8000 })
      .then((u) => {
        setUser(u);
        localStorage.setItem(USER_CACHE_KEY, JSON.stringify(u));
      })
      .catch((err) => {
        // Si es error de red pero tenemos usuario en caché, permitir modo offline
        if (!err.isNetworkError) {
          setToken(null);
          setUser(null);
          localStorage.removeItem(USER_CACHE_KEY);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<{ access_token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setToken(res.access_token);
    setUser(res.user);
    localStorage.setItem(USER_CACHE_KEY, JSON.stringify(res.user));
  };

  const register = async (data: {
    email: string;
    password: string;
    full_name: string;
    agent_code: string;
    branch: string;
  }) => {
    const res = await apiFetch<{ access_token: string; user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    setToken(res.access_token);
    setUser(res.user);
    localStorage.setItem(USER_CACHE_KEY, JSON.stringify(res.user));
  };

  const updateProfile = async (data: Partial<User>) => {
    const updated = await apiFetch<User>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    setUser(updated);
    localStorage.setItem(USER_CACHE_KEY, JSON.stringify(updated));
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    localStorage.removeItem(USER_CACHE_KEY);
  };

  return (
    <AuthContext.Provider value={{ user, loading, isOnline, login, register, updateProfile, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
