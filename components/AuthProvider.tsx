'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  FIELD_LIMITS,
  UNLIMITED_ADMIN_EXPIRY_MS,
  UserProfile,
} from '@/lib/prompts-seed';

export interface SessionUser {
  uid: string;
  email: string;
  displayName: string;
}

interface AuthApiUserPayload {
  uid: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  hasActiveAccess: boolean;
  isLifetime: boolean;
  blocked: boolean;
  planStatus: UserProfile['planStatus'];
  durationDays: number;
  accessExpiresAtIso: string;
}

interface AuthContextValue {
  user: SessionUser | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  hasActiveAccess: boolean;
  loading: boolean;
  signingIn: boolean;
  authError: string | null;
  needsAdminSetup: boolean;
  loginWithEmailPassword: (email: string, password: string) => Promise<boolean>;
  claimAdminPassword: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<boolean>;
  resetAdminSetup: () => void;
  logout: () => Promise<void>;
  updateDisplayName: (name: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function payloadToProfile(u: AuthApiUserPayload): UserProfile {
  const parsedExpiry = Date.parse(u.accessExpiresAtIso);
  return {
    uid: u.uid,
    email: u.email,
    displayName: u.displayName,
    planStatus: u.planStatus,
    isLifetime: u.isLifetime,
    blocked: u.blocked,
    durationDays: u.durationDays,
    accessExpiresAt: Number.isNaN(parsedExpiry)
      ? new Date(UNLIMITED_ADMIN_EXPIRY_MS)
      : new Date(parsedExpiry),
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const tokenRef = useRef<string | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdminState, setIsAdminState] = useState(false);
  const [hasActiveAccessState, setHasActiveAccessState] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);

  const applyAuthenticatedPayload = useCallback(
    (token: string, u: AuthApiUserPayload) => {
      tokenRef.current = token;
      setUser({
        uid: u.uid,
        email: u.email,
        displayName: u.displayName,
      });
      setProfile(payloadToProfile(u));
      setIsAdminState(Boolean(u.isAdmin));
      setHasActiveAccessState(Boolean(u.hasActiveAccess));
      setAuthError(null);
      setNeedsAdminSetup(false);
    },
    []
  );

  const clearSession = useCallback(() => {
    tokenRef.current = null;
    setUser(null);
    setProfile(null);
    setIsAdminState(false);
    setHasActiveAccessState(false);
  }, []);

  const loginWithEmailPassword = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      setSigningIn(true);
      setAuthError(null);
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: email.trim().toLowerCase(),
            password,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          needsAdminSetup?: boolean;
          token?: string;
          user?: AuthApiUserPayload;
          error?: string;
        };

        if (data.needsAdminSetup) {
          setNeedsAdminSetup(true);
          setAuthError(null);
          return false;
        }

        if (!res.ok || !data.ok || !data.token || !data.user) {
          setAuthError(data.error || 'E-mail ou senha incorretos.');
          return false;
        }

        applyAuthenticatedPayload(data.token, data.user);
        return true;
      } catch {
        setAuthError('Falha de conexão ao entrar. Tente novamente.');
        return false;
      } finally {
        setSigningIn(false);
      }
    },
    [applyAuthenticatedPayload]
  );

  const claimAdminPassword = useCallback(
    async (
      email: string,
      password: string,
      displayName?: string
    ): Promise<boolean> => {
      setSigningIn(true);
      setAuthError(null);
      try {
        const res = await fetch('/api/auth/admin-claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: email.trim().toLowerCase(),
            password,
            displayName,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          token?: string;
          user?: AuthApiUserPayload;
          error?: string;
        };

        if (!res.ok || !data.ok || !data.token || !data.user) {
          setAuthError(
            data.error || 'Não foi possível definir a senha administrativa.'
          );
          return false;
        }

        applyAuthenticatedPayload(data.token, data.user);
        return true;
      } catch {
        setAuthError('Falha ao configurar a conta administrativa.');
        return false;
      } finally {
        setSigningIn(false);
      }
    },
    [applyAuthenticatedPayload]
  );

  const resetAdminSetup = useCallback(() => {
    setNeedsAdminSetup(false);
    setAuthError(null);
  }, []);

  const logout = useCallback(async () => {
    clearSession();
    setAuthError(null);
    setNeedsAdminSetup(false);
  }, [clearSession]);

  const updateDisplayName = useCallback(async (name: string) => {
    const token = tokenRef.current;
    if (!token) return;
    const cleanName = name.trim().slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX);
    if (!cleanName) return;

    const res = await fetch('/api/auth/session', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ displayName: cleanName }),
    });
    if (res.ok) {
      setUser((prev) => (prev ? { ...prev, displayName: cleanName } : prev));
      setProfile((prev) => (prev ? { ...prev, displayName: cleanName } : prev));
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const token = tokenRef.current;
    if (!token) return;

    try {
      const res = await fetch('/api/auth/session', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSession();
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as { user?: AuthApiUserPayload };
      if (data.user) {
        applyAuthenticatedPayload(token, data.user);
      }
    } catch {
      // Ignore transient network errors
    }
  }, [applyAuthenticatedPayload, clearSession]);

  const getIdToken = useCallback(async () => {
    return tokenRef.current;
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      isAdmin: isAdminState,
      hasActiveAccess: hasActiveAccessState,
      loading: false,
      signingIn,
      authError,
      needsAdminSetup,
      loginWithEmailPassword,
      claimAdminPassword,
      resetAdminSetup,
      logout,
      updateDisplayName,
      refreshProfile,
      getIdToken,
    }),
    [
      user,
      profile,
      isAdminState,
      hasActiveAccessState,
      signingIn,
      authError,
      needsAdminSetup,
      loginWithEmailPassword,
      claimAdminPassword,
      resetAdminSetup,
      logout,
      updateDisplayName,
      refreshProfile,
      getIdToken,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser usado dentro de AuthProvider.');
  }
  return ctx;
}
