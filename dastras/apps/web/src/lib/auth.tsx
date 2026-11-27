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

/**
 * One /auth/refresh request at a time per page. Refresh tokens rotate on use, so two parallel
 * refreshes with the same cookie (React dev double-effects, or a 401 retry during bootstrap)
 * would otherwise race.
 */
let inflight: Promise<AuthResponse | null> | null = null;
function fetchSession(): Promise<AuthResponse | null> {
  inflight ??= api<AuthResponse>('/auth/refresh', { method: 'POST' })
    .then(
      (res) => res,
      () => null,
    )
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const token = useRef<string | null>(null);
  const [user, setUserState] = useState<SessionUser | null>(null);
  const [status, setStatus] = useState<Status>('loading');

  /** Exchange the httpOnly refresh cookie for a new access token (silent login). */
  const refresh = useCallback(
    (): Promise<string | null> =>
      fetchSession().then((res) => {
        token.current = res?.accessToken ?? null;
        setUserState(res?.user ?? null);
        setStatus(res ? 'authed' : 'anon');
        return res?.accessToken ?? null;
      }),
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

/**
 * For queries whose answer depends on who is asking (owner vs visitor): wait until the silent
 * login has resolved, and key the cache by viewer so login/logout refetches.
 */
export function useViewer(): { ready: boolean; viewerKey: string } {
  const { status, user } = useAuth();
  return { ready: status !== 'loading', viewerKey: user?.id ?? 'anon' };
}
