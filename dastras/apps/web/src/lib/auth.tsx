'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { AuthResponse, SessionUser } from '@dastras/shared';
import { api, registerAuth } from './api';

type Status = 'loading' | 'authed' | 'anon';

interface AuthState {
  status: Status;
  user: SessionUser | null;
  /** Call with the /auth/otp/verify response. */
  signIn: (res: AuthResponse) => void;
  signOut: () => Promise<void>;
  setUser: (u: SessionUser) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const token = useRef<string | null>(null);
  const [user, setUserState] = useState<SessionUser | null>(null);
  const [status, setStatus] = useState<Status>('loading');

  /** Exchange the httpOnly refresh cookie for a new access token (silent login). */
  const refresh = useCallback(
    (): Promise<string | null> =>
      api<AuthResponse>('/auth/refresh', { method: 'POST' }).then(
        (res) => {
          token.current = res.accessToken;
          setUserState(res.user);
          setStatus('authed');
          return res.accessToken;
        },
        () => {
          token.current = null;
          setUserState(null);
          setStatus('anon');
          return null;
        },
      ),
    [],
  );

  useEffect(() => {
    registerAuth(() => token.current, refresh);
    refresh().catch(() => undefined);
  }, [refresh]);

  const value = useMemo<AuthState>(
    () => ({
      status,
      user,
      signIn: (res) => {
        token.current = res.accessToken;
        setUserState(res.user);
        setStatus('authed');
      },
      signOut: async () => {
        await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
        token.current = null;
        setUserState(null);
        setStatus('anon');
      },
      setUser: (u) => setUserState(u),
    }),
    [status, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
