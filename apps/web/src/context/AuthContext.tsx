import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { User, UserRole } from '../types';
import { authApi } from '../services/api';
import { applyTheme, getStoredTheme } from '../utils/theme';

interface AuthContextType {
  user: User | null;
  role: UserRole | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, pass: string, portal?: 'customer' | 'builder' | 'admin') => Promise<User>;
  register: (data: { email: string; password: string; full_name: string; role: string }) => Promise<User>;
  setSession: (token: string, user: User) => void;
  refreshUser: () => Promise<User | null>;
  demoLogin: (role: UserRole) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function readStoredUser(): User | null {
  try {
    const raw = localStorage.getItem('hi_in_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.id === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

function readStoredToken(): string | null {
  try {
    const tok = localStorage.getItem('hi_in_token');
    if (!tok || tok === 'hiin_public_token') return null;
    return tok;
  } catch {
    return null;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => readStoredUser());
  const [token, setToken] = useState<string | null>(() => readStoredToken());
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(readStoredToken()));

  const clearSession = useCallback(() => {
    setToken(null);
    setUser(null);
    try {
      localStorage.removeItem('hi_in_token');
      localStorage.removeItem('hi_in_user');
    } catch {
      /* ignore storage errors */
    }
  }, []);

  const setSession = useCallback((nextToken: string, nextUser: User) => {
    setToken(nextToken);
    setUser(nextUser);
    try {
      localStorage.setItem('hi_in_token', nextToken);
      localStorage.setItem('hi_in_user', JSON.stringify(nextUser));
      sessionStorage.removeItem('hiin_session_expired_msg');
    } catch {
      /* ignore storage errors */
    }
  }, []);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    const currentTok = readStoredToken();
    if (!currentTok) {
      clearSession();
      return null;
    }
    try {
      const me = await authApi.getMe();
      setUser(me);
      localStorage.setItem('hi_in_user', JSON.stringify(me));
      return me;
    } catch {
      clearSession();
      return null;
    }
  }, [clearSession]);

  useEffect(() => {
    let active = true;
    const initialTok = readStoredToken();
    if (!initialTok) {
      setIsLoading(false);
      return;
    }
    authApi
      .getMe()
      .then((me) => {
        if (!active) return;
        setUser(me);
        localStorage.setItem('hi_in_user', JSON.stringify(me));
      })
      .catch((err) => {
        if (!active) return;
        const status = err?.response?.status;
        if (status === 401 || status === 403) {
          clearSession();
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [clearSession]);

  useEffect(() => {
    const onExpired = () => clearSession();
    window.addEventListener('auth-session-expired', onExpired);
    return () => window.removeEventListener('auth-session-expired', onExpired);
  }, [clearSession]);

  const login = async (email: string, pass: string, portal?: 'customer' | 'builder' | 'admin'): Promise<User> => {
    const res = await authApi.login(email, pass, portal);
    setSession(res.access_token, res.user);
    return res.user;
  };

  const register = async (data: { email: string; password: string; full_name: string; role: string }): Promise<User> => {
    const res = await authApi.register(data);
    setSession(res.access_token, res.user);
    return res.user;
  };

  const demoLogin = async (targetRole: UserRole) => {
    const res = await authApi.demoLogin(targetRole);
    setSession(res.access_token, res.user);
  };

  const logout = useCallback(() => {
    const tok = readStoredToken();
    if (tok) {
      authApi.logout().catch(() => {});
    }
    clearSession();
  }, [clearSession]);

  // BUG-007: Apply persisted user theme at app root on load and user change
  useEffect(() => {
    applyTheme(getStoredTheme(user?.id));
  }, [user?.id]);

  // BUG-019: Optional env-configurable idle timeout (disabled by default unless VITE_IDLE_TIMEOUT_MINUTES > 0)
  useEffect(() => {
    const rawMinutes = Number(import.meta.env.VITE_IDLE_TIMEOUT_MINUTES || 0);
    if (!token || !Number.isFinite(rawMinutes) || rawMinutes <= 0) return;
    const timeoutMs = rawMinutes * 60 * 1000;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const resetTimer = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        logout();
      }, timeoutMs);
    };
    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    resetTimer();
    return () => {
      if (timer) clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [token, logout]);

  return (
    <AuthContext.Provider
      value={{
        user,
        role: user?.role ?? null,
        token,
        isAuthenticated: Boolean(token && user),
        isLoading,
        login,
        register,
        setSession,
        refreshUser,
        demoLogin,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
