import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError } from './api';
import type { RegisterPendingResponse, User } from '../types';

const TOKEN_STORAGE_KEY = 'plotter_token';
const USER_STORAGE_KEY = 'plotter_user_v1';
const IDB_NAME = 'alisson_auth_store';
const IDB_STORE = 'kv';

function idbWrite(key: string, value: string | null): void {
  if (typeof indexedDB === 'undefined') return;
  try {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => {
      try {
        const tx = req.result.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        if (value === null) store.delete(key);
        else store.put(value, key);
      } catch {}
    };
  } catch {}
}

function idbRead(key: string): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        try {
          const tx = req.result.transaction(IDB_STORE, 'readonly');
          const getReq = tx.objectStore(IDB_STORE).get(key);
          getReq.onsuccess = () => resolve(typeof getReq.result === 'string' ? getReq.result : null);
          getReq.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readCachedUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function saveSessionStorage(token: string, user: User): void {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  } catch {}
  idbWrite(TOKEN_STORAGE_KEY, token);
  idbWrite(USER_STORAGE_KEY, JSON.stringify(user));
  try {
    void navigator.storage?.persist?.();
  } catch {}
}

function clearSessionStorage(): void {
  try {
    sessionStorage.removeItem('temp_user_pwd');
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
  } catch {}
  idbWrite(TOKEN_STORAGE_KEY, null);
  idbWrite(USER_STORAGE_KEY, null);
}

interface AuthContextValue {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (email: string, password: string, totpCode?: string) => Promise<void>;
  register: (name: string, email: string, password: string, acceptedTerms: boolean, referralCode?: string) => Promise<RegisterPendingResponse | null>;
  confirmRegister: (email: string, code: string, password?: string) => Promise<void>;
  logout: (options?: { skipServer?: boolean }) => Promise<void>;
  updateUser: (patch: Partial<User>) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem(TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [user, setUser] = useState<User | null>(() => (token ? readCachedUser() : null));
  const [isLoading, setIsLoading] = useState(() => Boolean(token && !readCachedUser()));

  // Se localStorage foi limpo pelo WebView/OS ao reabrir o PWA, tenta restaurar do IndexedDB.
  useEffect(() => {
    if (token) return;
    let cancelled = false;
    void (async () => {
      const savedToken = await idbRead(TOKEN_STORAGE_KEY);
      if (cancelled || !savedToken) {
        if (!cancelled) setIsLoading(false);
        return;
      }
      const savedUserRaw = await idbRead(USER_STORAGE_KEY);
      try {
        localStorage.setItem(TOKEN_STORAGE_KEY, savedToken);
        if (savedUserRaw) localStorage.setItem(USER_STORAGE_KEY, savedUserRaw);
      } catch {}
      if (savedUserRaw) {
        try {
          setUser(JSON.parse(savedUserRaw) as User);
        } catch {}
      }
      setToken(savedToken);
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (!token) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    const syncMe = () => {
      api
        .me(token)
        .then((response) => {
          if (cancelled) return;
          setUser(response.user);
          saveSessionStorage(token, response.user);
        })
        .catch((err) => {
          if (cancelled) return;
          // Só desloga se o servidor confirmar explicitamente que o token é inválido/bloqueado (401/403).
          // Falha de rede ao reabrir o app no celular NUNCA deve apagar a sessão salva.
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            clearSessionStorage();
            setToken(null);
            setUser(null);
          }
        })
        .finally(() => {
          if (!cancelled) setIsLoading(false);
        });
    };

    syncMe();
    const onOnline = () => syncMe();
    window.addEventListener('online', onOnline);
    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
    };
  }, [token]);

  const login = useCallback(async (email: string, password: string, totpCode?: string) => {
    const response = await api.login({ email, password, totp_code: totpCode?.trim() || undefined });
    saveSessionStorage(response.token, response.user);
    try {
      sessionStorage.setItem('temp_user_pwd', password);
    } catch {}
    setToken(response.token);
    setUser(response.user);
  }, []);

  const register = useCallback(async (name: string, email: string, password: string, acceptedTerms: boolean, referralCode?: string): Promise<RegisterPendingResponse | null> => {
    const response = await api.register({
      name,
      email,
      password,
      accepted_terms: acceptedTerms,
      referral_code: referralCode?.trim() || undefined,
    });
    if ('requires_verification' in response) {
      return response;
    }
    saveSessionStorage(response.token, response.user);
    try {
      sessionStorage.setItem('temp_user_pwd', password);
    } catch {}
    setToken(response.token);
    setUser(response.user);
    return null;
  }, []);

  const confirmRegister = useCallback(async (email: string, code: string, password?: string) => {
    const response = await api.confirmRegister({ email, code });
    saveSessionStorage(response.token, response.user);
    if (password) {
      try {
        sessionStorage.setItem('temp_user_pwd', password);
      } catch {}
    }
    setToken(response.token);
    setUser(response.user);
  }, []);

  const logout = useCallback(async (options?: { skipServer?: boolean }) => {
    if (token && !options?.skipServer) {
      try {
        await api.logout(token);
      } catch {
        // token pode ja estar expirado, seguimos limpando o estado local mesmo assim
      }
    }
    clearSessionStorage();
    setToken(null);
    setUser(null);
  }, [token]);

  const updateUser = useCallback((patch: Partial<User>) => {
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      if (token) saveSessionStorage(token, next);
      return next;
    });
  }, [token]);

  const value = useMemo<AuthContextValue>(
    () => ({ user, token, isLoading, login, register, confirmRegister, logout, updateUser }),
    [user, token, isLoading, login, register, confirmRegister, logout, updateUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (context === null) {
    throw new Error('useAuth precisa ser usado dentro de um AuthProvider.');
  }
  return context;
}

export { ApiError };
