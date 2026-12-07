/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './client/context/AuthContext';
import { LandingPage } from './client/pages/LandingPage';
import { ClientPortal } from './client/pages/portal/ClientPortal';
import { AdminConsole } from './client/pages/admin/AdminConsole';
import { DemoVerificationPage } from './client/pages/DemoVerificationPage';

function AppRouter() {
  const { firebaseUser, profile, activeCompany, authBlockError, loading, signOut } = useAuth();
  const [surface, setSurface] = useState<'console' | 'landing'>('console');
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname || '/');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = (targetPath: string, nextSurface?: 'console' | 'landing') => {
    if (typeof window !== 'undefined') {
      const [cleanPath, hash] = targetPath.split('#');
      const finalPath = cleanPath || '/';
      if (window.location.pathname !== finalPath) {
        window.history.pushState({}, '', targetPath);
      } else if (hash) {
        window.location.hash = hash;
      }
      setPathname(finalPath);
      if (hash) {
        requestAnimationFrame(() => {
          const el = document.getElementById(hash);
          el?.scrollIntoView({ behavior: 'smooth' });
        });
      } else {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    }
    if (nextSurface) {
      setSurface(nextSurface);
    }
  };

  const normalizedPath = pathname.toLowerCase();
  const isDemoRoute = normalizedPath.startsWith('/demo-verification');
  const isOwnerRoute = normalizedPath.startsWith('/owner') || normalizedPath.startsWith('/admin');

  if (isDemoRoute) {
    return (
      <DemoVerificationPage
        isSignedIn={Boolean(firebaseUser)}
        onBackHome={() => navigateTo('/', 'landing')}
        onContactSupport={() => navigateTo('/#contact', 'landing')}
        onOpenConsole={() => navigateTo('/', 'console')}
      />
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl px-6 py-4 shadow-xs flex items-center gap-3 text-sm text-slate-600">
          <span className="w-4 h-4 rounded-full border-2 border-blue-600 border-t-transparent animate-spin" aria-hidden="true" />
          <span>Loading INCORRUPT FaceAuth Platform...</span>
        </div>
      </div>
    );
  }

  if (!firebaseUser || surface === 'landing') {
    return (
      <LandingPage
        onEnterConsole={() => setSurface('console')}
        onStartDemoVerification={() => navigateTo('/demo-verification')}
      />
    );
  }

  if (
    authBlockError ||
    (profile?.role !== 'super_admin' &&
      activeCompany &&
      (activeCompany.status === 'blocked' || activeCompany.status === 'deleted'))
  ) {
    const isDeleted =
      authBlockError?.errorCode === 'ACCOUNT_DELETED' ||
      authBlockError?.errorCode === 'COMPANY_DELETED' ||
      activeCompany?.status === 'deleted';
    const message =
      authBlockError?.error ||
      (isDeleted
        ? `This workspace has been permanently deactivated. ${activeCompany?.statusReason || ''}`
        : `This company account is currently blocked by INCORRUPT PRIVATE LIMITED. ${activeCompany?.statusReason || ''}`);

    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 shadow-xs space-y-4">
          <div className="text-xs font-mono text-red-600 font-semibold">
            {isDeleted ? 'Account Deleted / Deactivated' : 'Account Blocked'}
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            {isDeleted ? 'Workspace Permanently Deactivated' : 'Workspace Access Blocked'}
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">{message}</p>
          <div className="flex items-center gap-3 pt-2">
            <button
              onClick={() => setSurface('landing')}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap transition-colors"
            >
              Visit Public Website
            </button>
            <button
              onClick={signOut}
              className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isOwnerRoute && profile?.role !== 'super_admin') {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 shadow-xs space-y-4">
          <div className="text-xs font-mono text-red-600 font-semibold">HTTP 403 · Access Restricted</div>
          <h1 className="text-xl font-bold text-slate-900">Owner Portal Restricted</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            This portal belongs exclusively to authorized INCORRUPT PRIVATE LIMITED platform administrators. Client accounts cannot access Owner operations.
          </p>
          <div className="flex items-center gap-3 pt-2">
            <button
              onClick={() => {
                window.history.replaceState({}, '', '/');
                setPathname('/');
                setSurface('console');
              }}
              className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 whitespace-nowrap transition-colors"
            >
              Return to Client Portal
            </button>
            <button
              onClick={signOut}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (profile?.role === 'super_admin') {
    return (
      <AdminConsole
        onViewLanding={() => setSurface('landing')}
      />
    );
  }

  return (
    <ClientPortal
      onViewLanding={() => setSurface('landing')}
    />
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  );
}
