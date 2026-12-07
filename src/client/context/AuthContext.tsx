import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  reauthenticateWithPopup,
  signOut as fbSignOut,
  type User,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../../lib/firebase';

export interface DbUserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  role: 'super_admin' | 'company_owner' | 'developer';
  emailVerified: boolean;
  totpEnabled: boolean;
  status: string;
  mobileCountryCode?: string;
  mobileNumber?: string;
  country?: string;
  lastLoginAt?: string;
  lastActivityAt?: string;
  ownerOrganization?: string;
}

export interface CompanyWorkspace {
  id: number;
  clientCode?: string;
  companyCode?: string;
  name: string;
  clientName?: string;
  registeredApplicationName?: string;
  slug: string;
  website: string;
  country: string;
  mobileCountryCode?: string;
  mobileNumber?: string;
  gstNumber?: string;
  billingEmail: string;
  contactEmail?: string;
  status: string;
  statusReason?: string;
  retentionDays: number;
  memberRole: string;
}

export interface AuthBlockError {
  errorCode?: string;
  error: string;
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: DbUserProfile | null;
  companies: CompanyWorkspace[];
  activeCompany: CompanyWorkspace | null;
  setActiveCompanyId: (id: number) => void;
  authBlockError: AuthBlockError | null;
  loading: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  signInWithGoogle: () => Promise<void>;
  signInAsDevAdmin: () => Promise<void>;
  reauthenticateWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  apiFetch: <T = unknown>(path: string, options?: RequestInit) => Promise<T>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<DbUserProfile | null>(null);
  const [companies, setCompanies] = useState<CompanyWorkspace[]>([]);
  const [activeCompanyId, setActiveCompanyId] = useState<number | null>(null);
  const [authBlockError, setAuthBlockError] = useState<AuthBlockError | null>(null);
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      document.documentElement.classList.toggle('dark', next === 'dark');
      return next;
    });
  }, []);

  const fetchMe = useCallback(async (user: User) => {
    const token = await user.getIdToken();
    setIdToken(token);
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { errorCode?: string; error?: string };
      if (res.status === 403) {
        setAuthBlockError({
          errorCode: errData.errorCode || 'ACCOUNT_RESTRICTED',
          error: errData.error || 'Your account access has been restricted by INCORRUPT PRIVATE LIMITED.',
        });
        setProfile(null);
        setCompanies([]);
        return;
      }
      throw new Error(errData.error || 'Failed to load profile');
    }
    const data = (await res.json()) as {
      user: DbUserProfile;
      companies: CompanyWorkspace[];
    };
    setAuthBlockError(null);
    setProfile(data.user);
    setCompanies(data.companies);
    setActiveCompanyId((prev) => {
      if (prev && data.companies.some((c) => c.id === prev)) return prev;
      return data.companies[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    if (import.meta.env.DEV) {
      const savedToken = localStorage.getItem('dev_admin_token');
      if (savedToken === 'dev-mock-admin-token') {
        signInAsDevAdmin().finally(() => setLoading(false));
        return;
      }
    }

    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setIdToken(null);
        setProfile(null);
        setCompanies([]);
        setActiveCompanyId(null);
        setAuthBlockError(null);
        setLoading(false);
        return;
      }
      try {
        await fetchMe(user);
      } catch (err) {
        console.error('Auth sync error:', err);
      } finally {
        setLoading(false);
      }
    });
    return unsub;
  }, [fetchMe]);

  const refreshProfile = useCallback(async () => {
    if (firebaseUser) {
      await fetchMe(firebaseUser);
    }
  }, [firebaseUser, fetchMe]);

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleAuthProvider);
  }, []);

  const signInAsDevAdmin = useCallback(async () => {
    if (!import.meta.env.DEV) return;
    const mockToken = 'dev-mock-admin-token';
    setIdToken(mockToken);
    localStorage.setItem('dev_admin_token', mockToken);
    const mockUser = {
      uid: 'dev-super-admin-uid',
      email: 'admin@incorrupt.local',
      displayName: 'Super Admin (Dev)',
      getIdToken: async () => mockToken,
    } as unknown as User;
    setFirebaseUser(mockUser);
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${mockToken}` },
    });
    if (res.ok) {
      const data = (await res.json()) as { user: DbUserProfile; companies: CompanyWorkspace[] };
      setProfile(data.user);
      setCompanies(data.companies);
    }
  }, []);

  const reauthenticateWithGoogle = useCallback(async () => {
    if (!auth.currentUser) throw new Error('Not signed in');
    await reauthenticateWithPopup(auth.currentUser, googleAuthProvider);
    await auth.currentUser.getIdToken(true);
  }, []);

  const signOut = useCallback(async () => {
    localStorage.removeItem('dev_admin_token');
    await fbSignOut(auth).catch(() => {});
    setFirebaseUser(null);
    setIdToken(null);
    setProfile(null);
    setCompanies([]);
    setAuthBlockError(null);
  }, []);

  const apiFetch = useCallback(
    async <T = unknown>(path: string, options: RequestInit = {}): Promise<T> => {
      const freshToken = firebaseUser ? await firebaseUser.getIdToken() : idToken;
      const headers = new Headers(options.headers || {});
      if (freshToken) headers.set('Authorization', `Bearer ${freshToken}`);
      if (activeCompanyId) headers.set('X-Company-Id', String(activeCompanyId));
      if (options.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(path, { ...options, headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as { error?: string; message?: string }).error || (data as { message?: string }).message || `Request failed (${res.status})`);
      }
      return data as T;
    },
    [firebaseUser, idToken, activeCompanyId]
  );

  const activeCompany = companies.find((c) => c.id === activeCompanyId) ?? companies[0] ?? null;

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        companies,
        activeCompany,
        setActiveCompanyId,
        authBlockError,
        loading,
        theme,
        toggleTheme,
        signInWithGoogle,
        signInAsDevAdmin,
        reauthenticateWithGoogle,
        signOut,
        refreshProfile,
        apiFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
