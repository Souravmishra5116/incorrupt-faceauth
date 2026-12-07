import React, { useEffect, useState, useCallback } from 'react';
import {
  LayoutDashboard,
  AppWindow,
  KeyRound,
  ScanFace,
  CreditCard,
  Activity,
  ShieldAlert,
  Download,
  LifeBuoy,
  LogOut,
  Plus,
  Trash2,
  Copy,
  Check,
  Bell,
  Menu,
  Lock,
  Pencil,
  RefreshCw,
  SlidersHorizontal,
  ArrowLeftRight,
  History,
  AlertTriangle,
  X,
  FileWarning,
  Smartphone,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { TestingLab } from '../../components/TestingLab';
import { ApiKeyModal } from '../../components/ApiKeyModal';
import { COUNTRIES, DIAL_CODE_OPTIONS, findCountryByName } from '../../../shared/countries';

type PortalTab =
  | 'overview'
  | 'apps'
  | 'keys'
  | 'tester'
  | 'verifications'
  | 'billing'
  | 'logs'
  | 'privacy'
  | 'docs'
  | 'support';

const DELETION_REASONS = [
  { code: 'incorrect_verification', label: 'Incorrect Verification Result' },
  { code: 'duplicate_record', label: 'Duplicate Biometric Record' },
  { code: 'wrong_user_id', label: 'Wrong External User ID' },
  { code: 'test_development', label: 'Test / Development Session' },
  { code: 'user_requested', label: 'End-User Erasure Request' },
  { code: 'privacy_removal', label: 'Privacy / Compliance Removal' },
  { code: 'other', label: 'Other (Specify Below)' },
];

const CHALLENGE_OPTIONS = [
  'look_straight',
  'turn_left',
  'turn_right',
  'look_up',
  'look_down',
  'blink',
  'smile',
  'return_center',
];

export function ClientPortal({
  onViewLanding,
}: {
  onViewLanding?: () => void;
}) {
  const {
    profile,
    activeCompany,
    companies,
    setActiveCompanyId,
    refreshProfile,
    reauthenticateWithGoogle,
    signOut,
    apiFetch,
  } = useAuth();

  const [tab, setTab] = useState<PortalTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');

  // Company onboarding form when user has no workspace yet
  const [regClientName, setRegClientName] = useState(profile?.displayName || '');
  const [regName, setRegName] = useState('');
  const [regAppName, setRegAppName] = useState('');
  const [regCountryCode, setRegCountryCode] = useState('+91');
  const [regMobile, setRegMobile] = useState('');
  const [regCountry, setRegCountry] = useState('India');
  const [regGst, setRegGst] = useState('');
  const [regWebsite, setRegWebsite] = useState('');
  const [regPlatform, setRegPlatform] = useState('web');
  const [regAppIdentifier, setRegAppIdentifier] = useState('');
  const [regAllowedDomains, setRegAllowedDomains] = useState('');
  const [regPlanId, setRegPlanId] = useState<number>(0);
  const [regTermsAccepted, setRegTermsAccepted] = useState(false);
  const [showTermsSummary, setShowTermsSummary] = useState(false);
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [registrationReceipt, setRegistrationReceipt] = useState<any>(null);

  // Portal domain state
  const [apps, setApps] = useState<any[]>([]);
  const [activeBoundApp, setActiveBoundApp] = useState<any>(null);
  const [licenses, setLicenses] = useState<any[]>([]);
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [devices, setDevices] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<any[]>([]);
  const [docs, setDocs] = useState<any[]>([]);
  const [sdkVersions, setSdkVersions] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);

  // Phase 2 & 5 state: Transfer, Platforms, Verifications, Duplicates, Deletions, Security Events
  const [transferEligibility, setTransferEligibility] = useState<any>(null);
  const [transfers, setTransfers] = useState<any[]>([]);
  const [verifications, setVerifications] = useState<any[]>([]);
  const [verifTotal, setVerifTotal] = useState(0);
  const [verifPage, setVerifPage] = useState(1);
  const [verifStatusFilter, setVerifStatusFilter] = useState('all');
  const [verifTypeFilter, setVerifTypeFilter] = useState('all');
  const [verifSearch, setVerifSearch] = useState('');
  const [duplicateAlerts, setDuplicateAlerts] = useState<any[]>([]);
  const [deletionRequests, setDeletionRequests] = useState<any[]>([]);
  const [securityEvents, setSecurityEvents] = useState<any[]>([]);

  // Initial App Creation (only when no active app exists)
  const [newAppName, setNewAppName] = useState('');
  const [newAppBundle, setNewAppBundle] = useState('');
  const [newAppPlatform, setNewAppPlatform] = useState('web');
  const [newAppAllowedDomains, setNewAppAllowedDomains] = useState('');
  const [newAppGpsEnabled, setNewAppGpsEnabled] = useState(true);
  const [newAppGps, setNewAppGps] = useState(false);
  const [newAppLiveness, setNewAppLiveness] = useState<'layered' | 'active' | 'passive'>('layered');
  const [newAppVoiceLang, setNewAppVoiceLang] = useState<'en' | 'hi' | 'hinglish'>('en');
  const [newAppThreshold, setNewAppThreshold] = useState('0.78');

  // Edit Bound App Policy
  const [editingApp, setEditingApp] = useState<any>(null);
  const [editAppName, setEditAppName] = useState('');
  const [editAppBundle, setEditAppBundle] = useState('');
  const [editAppAllowedDomains, setEditAppAllowedDomains] = useState('');
  const [editAppGpsEnabled, setEditAppGpsEnabled] = useState(true);
  const [editAppGpsRequired, setEditAppGpsRequired] = useState(false);
  const [editAppLat, setEditAppLat] = useState('');
  const [editAppLng, setEditAppLng] = useState('');
  const [editAppRadius, setEditAppRadius] = useState('500');
  const [editAppAccuracy, setEditAppAccuracy] = useState('300');
  const [editAppLiveness, setEditAppLiveness] = useState<'layered' | 'active' | 'passive'>('layered');
  const [editAppVoiceLang, setEditAppVoiceLang] = useState<'en' | 'hi' | 'hinglish'>('en');
  const [editAppChallenges, setEditAppChallenges] = useState<string[]>([]);
  const [editAppThreshold, setEditAppThreshold] = useState('0.78');
  const [editAppDupEnabled, setEditAppDupEnabled] = useState(true);
  const [editAppDupThreshold, setEditAppDupThreshold] = useState('0.88');
  const [editAppStatus, setEditAppStatus] = useState<'active' | 'disabled'>('active');

  // Multi-platform registration under bound app
  const [regPlatType, setRegPlatType] = useState('android');
  const [regPlatIdentifier, setRegPlatIdentifier] = useState('');
  const [regPlatCert, setRegPlatCert] = useState('');
  const [regPlatOrigins, setRegPlatOrigins] = useState('');

  // Transfer SDK Wizard Modal
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [txNewAppName, setTxNewAppName] = useState('');
  const [txNewPlatform, setTxNewPlatform] = useState('web');
  const [txNewIdentifier, setTxNewIdentifier] = useState('');
  const [txCertFingerprint, setTxCertFingerprint] = useState('');
  const [txAllowedDomains, setTxAllowedDomains] = useState('');
  const [txReason, setTxReason] = useState('');
  const [txTotpCode, setTxTotpCode] = useState('');
  const [txConfirm, setTxConfirm] = useState(false);
  const [txSubmitting, setTxSubmitting] = useState(false);

  // API Key Management (1 Active Credential Policy)
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyEnv, setNewKeyEnv] = useState<'development' | 'production'>('development');
  const [revealedKeyData, setRevealedKeyData] = useState<{
    rawKey: string;
    keyName: string;
    environment: string;
    appName: string;
  } | null>(null);
  const [renamingKeyId, setRenamingKeyId] = useState<number | null>(null);
  const [renameKeyValue, setRenameKeyValue] = useState('');
  const [copiedId, setCopiedId] = useState<string>('');

  // Deletion Request Modal
  const [deleteTargetSession, setDeleteTargetSession] = useState<any>(null);
  const [delReasonCode, setDelReasonCode] = useState('incorrect_verification');
  const [delExplanation, setDelExplanation] = useState('');
  const [delConfirmed, setDelConfirmed] = useState(false);
  const [delSubmitting, setDelSubmitting] = useState(false);

  // Manual Payment Form
  const [checkoutPlanId, setCheckoutPlanId] = useState<number>(0);
  const [checkoutMethodId, setCheckoutMethodId] = useState<number>(0);
  const [txRef, setTxRef] = useState('');
  const [screenshotData, setScreenshotData] = useState('');

  // Retention & 2FA
  const [retentionDays, setRetentionDays] = useState('90');
  const [totpQr, setTotpQr] = useState('');
  const [totpSecret, setTotpSecret] = useState('');
  const [totpCode, setTotpCode] = useState('');

  // Support ticket
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMsg, setTicketMsg] = useState('');
  const [ticketReply, setTicketReply] = useState<Record<number, string>>({});

  const loadVerifications = useCallback(async () => {
    if (!activeCompany) return;
    try {
      const qs = new URLSearchParams({
        page: String(verifPage),
        pageSize: '20',
        status: verifStatusFilter,
        sessionType: verifTypeFilter,
        search: verifSearch,
      });
      const res = await apiFetch<any>(`/api/portal/verifications?${qs.toString()}`);
      setVerifications(res.verifications || []);
      setVerifTotal(res.total || 0);
    } catch {
      // handled at workspace level
    }
  }, [activeCompany, apiFetch, verifPage, verifSearch, verifStatusFilter, verifTypeFilter]);

  const loadWorkspaceData = useCallback(async () => {
    if (!activeCompany) return;
    setBannerError('');
    try {
      const [
        appsRes,
        licRes,
        keysRes,
        anaRes,
        devRes,
        bioRes,
        subRes,
        payRes,
        plansRes,
        methodsRes,
        docsRes,
        sdkRes,
        tickRes,
        notifRes,
        eligRes,
        txRes,
        dupRes,
        delRes,
        secRes,
      ] = await Promise.all([
        apiFetch<any>('/api/portal/apps'),
        apiFetch<any>('/api/portal/licenses'),
        apiFetch<any>('/api/portal/api-keys'),
        apiFetch<any>('/api/portal/analytics'),
        apiFetch<any>('/api/portal/devices'),
        apiFetch<any>('/api/portal/biometrics'),
        apiFetch<any>('/api/portal/subscriptions'),
        apiFetch<any>('/api/portal/payments'),
        fetch('/api/plans').then((r) => r.json()),
        fetch('/api/payment-methods').then((r) => r.json()),
        fetch('/api/docs').then((r) => r.json()),
        fetch('/api/sdk-versions').then((r) => r.json()),
        apiFetch<any>('/api/portal/tickets'),
        apiFetch<any>('/api/portal/notifications'),
        apiFetch<any>('/api/portal/applications/transfer-eligibility'),
        apiFetch<any>('/api/portal/applications/transfers'),
        apiFetch<any>('/api/portal/duplicate-alerts'),
        apiFetch<any>('/api/portal/deletion-requests'),
        apiFetch<any>('/api/portal/security-events'),
      ]);

      setApps(appsRes.applications || []);
      setActiveBoundApp(appsRes.activeApplication || null);
      setLicenses(licRes.licenses || []);
      setApiKeys(keysRes.apiKeys || []);
      setAnalytics(anaRes);
      setDevices(devRes.devices || []);
      setTemplates(bioRes.templates || []);
      setSubscriptions(subRes.subscriptions || []);
      setPayments(payRes.payments || []);
      setPlans(plansRes.plans || []);
      if (plansRes.plans?.length && !checkoutPlanId) {
        const firstPaid = plansRes.plans.find((p: any) => p.priceCents > 0) || plansRes.plans[0];
        setCheckoutPlanId(firstPaid.id);
      }
      setPaymentMethods(methodsRes.paymentMethods || []);
      if (methodsRes.paymentMethods?.length && !checkoutMethodId) {
        setCheckoutMethodId(methodsRes.paymentMethods[0].id);
      }
      setDocs(docsRes.docs || []);
      setSdkVersions(sdkRes.sdkVersions || []);
      setTickets(tickRes.tickets || []);
      setNotifications(notifRes.notifications || []);
      setTransferEligibility(eligRes);
      setTransfers(txRes.transfers || []);
      setDuplicateAlerts(dupRes.alerts || []);
      setDeletionRequests(delRes.requests || []);
      setSecurityEvents(secRes.events || []);
      setRetentionDays(String(activeCompany.retentionDays || 90));
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Failed to load workspace');
    }
  }, [activeCompany, apiFetch, checkoutMethodId, checkoutPlanId]);

  useEffect(() => {
    if (profile?.displayName && !regClientName) {
      setRegClientName(profile.displayName);
    }
  }, [profile?.displayName, regClientName]);

  // Load public plans even before activeCompany exists (for onboarding plan selection)
  useEffect(() => {
    if (activeCompany) return;
    fetch('/api/plans')
      .then((r) => r.json())
      .then((res) => {
        const list = res.plans || [];
        setPlans(list);
        if (list.length > 0 && !regPlanId) {
          const freePlan = list.find((p: any) => p.billingCycle === 'free') || list[0];
          setRegPlanId(freePlan.id);
        }
      })
      .catch(() => {});
  }, [activeCompany, regPlanId]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  useEffect(() => {
    loadVerifications();
  }, [loadVerifications]);

  const copyText = (id: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 1800);
  };

  const handleRegisterCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerError('');
    if (!regTermsAccepted) {
      setBannerError('Please review and accept the Terms & Conditions to complete registration.');
      return;
    }
    setRegSubmitting(true);
    try {
      const parsedDomains = regAllowedDomains
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiFetch<any>('/api/auth/register-company', {
        method: 'POST',
        body: JSON.stringify({
          clientName: regClientName,
          companyName: regName,
          applicationName: regAppName,
          email: profile?.email,
          mobileCountryCode: regCountryCode,
          mobileNumber: regMobile,
          country: regCountry,
          gstNumber: regGst.trim() || undefined,
          website: regWebsite.trim() || undefined,
          platform: regPlatform,
          appIdentifier: regAppIdentifier.trim() || undefined,
          allowedDomains: parsedDomains.length > 0 ? parsedDomains : undefined,
          billingEmail: profile?.email,
          planId: regPlanId || undefined,
          termsAccepted: regTermsAccepted,
          termsVersion: 'v1.0',
        }),
      });
      setRegistrationReceipt(res);
      await refreshProfile();
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setRegSubmitting(false);
    }
  };

  const toggleChallengeItem = (list: string[], item: string, setter: (v: string[]) => void) => {
    if (list.includes(item)) {
      if (list.length <= 1) return;
      setter(list.filter((c) => c !== item));
    } else {
      setter([...list, item]);
    }
  };

  const handleBindInitialApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerError('');
    try {
      const parsedDomains = newAppAllowedDomains
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await apiFetch<any>('/api/portal/apps', {
        method: 'POST',
        body: JSON.stringify({
          name: newAppName,
          bundleId: newAppBundle,
          primaryPlatform: newAppPlatform,
          allowedDomains: parsedDomains.length > 0 ? parsedDomains : undefined,
          gpsEnabled: newAppGpsEnabled,
          gpsRequired: newAppGpsEnabled && newAppGps,
          livenessMode: newAppLiveness,
          voiceLanguage: newAppVoiceLang,
          matchThreshold: Number(newAppThreshold || 0.78),
        }),
      });
      setNewAppName('');
      setNewAppBundle('');
      setNewAppAllowedDomains('');
      setBannerSuccess('Application bound to your account license.');
      await loadWorkspaceData();
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Failed to bind application');
    }
  };

  const startEditApp = (app: any) => {
    setEditingApp(app);
    setEditAppName(app.name || '');
    setEditAppBundle(app.bundleId || '');
    setEditAppAllowedDomains(
      Array.isArray(app.allowedDomains)
        ? app.allowedDomains.filter((d: string) => d && d !== '*').join(', ')
        : ''
    );
    setEditAppGpsEnabled(app.gpsEnabled !== false);
    setEditAppGpsRequired(Boolean(app.gpsRequired));
    setEditAppLat(app.geofenceLat !== null && app.geofenceLat !== undefined ? String(app.geofenceLat) : '');
    setEditAppLng(app.geofenceLng !== null && app.geofenceLng !== undefined ? String(app.geofenceLng) : '');
    setEditAppRadius(String(app.geofenceRadiusM || 500));
    setEditAppAccuracy(String(app.gpsAccuracyThresholdM || 300));
    setEditAppLiveness(app.livenessMode || 'layered');
    setEditAppVoiceLang(app.voiceLanguage || 'en');
    setEditAppChallenges(
      Array.isArray(app.requiredChallenges) && app.requiredChallenges.length > 0
        ? app.requiredChallenges
        : ['look_straight', 'turn_left', 'turn_right', 'blink', 'return_center']
    );
    setEditAppThreshold(String(app.matchThreshold ?? 0.78));
    setEditAppDupEnabled(app.duplicateDetectionEnabled !== false);
    setEditAppDupThreshold(String(app.duplicateThreshold ?? 0.88));
    setEditAppStatus(app.status === 'disabled' ? 'disabled' : 'active');
  };

  const handleSaveAppPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingApp) return;
    setBannerError('');
    try {
      const parsedDomains = editAppAllowedDomains
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await apiFetch(`/api/portal/apps/${editingApp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editAppName,
          bundleId: editAppBundle,
          allowedDomains: parsedDomains,
          gpsEnabled: editAppGpsEnabled,
          gpsRequired: editAppGpsEnabled && editAppGpsRequired,
          geofenceLat: editAppLat.trim() ? Number(editAppLat) : null,
          geofenceLng: editAppLng.trim() ? Number(editAppLng) : null,
          geofenceRadiusM: Number(editAppRadius || 500),
          gpsAccuracyThresholdM: Number(editAppAccuracy || 300),
          livenessMode: editAppLiveness,
          voiceLanguage: editAppVoiceLang,
          requiredChallenges: editAppChallenges,
          matchThreshold: Number(editAppThreshold || 0.78),
          duplicateDetectionEnabled: editAppDupEnabled,
          duplicateThreshold: Number(editAppDupThreshold || 0.88),
          status: editAppStatus,
        }),
      });
      setEditingApp(null);
      setBannerSuccess('Bound application security policy updated.');
      await loadWorkspaceData();
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Failed to update application policy');
    }
  };

  const handleRegisterPlatform = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBoundApp) return;
    setBannerError('');
    try {
      await apiFetch(`/api/portal/apps/${activeBoundApp.id}/platforms`, {
        method: 'POST',
        body: JSON.stringify({
          platform: regPlatType,
          appIdentifier: regPlatIdentifier,
          certFingerprint: regPlatCert,
          allowedOrigins: regPlatOrigins
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      setRegPlatIdentifier('');
      setRegPlatCert('');
      setRegPlatOrigins('');
      setBannerSuccess(`Registered ${regPlatType} identifier under '${activeBoundApp.name}'.`);
      await loadWorkspaceData();
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Failed to register platform identifier');
    }
  };

  const handleExecuteTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerError('');
    setTxSubmitting(true);
    try {
      const res = await apiFetch<any>('/api/portal/applications/transfer', {
        method: 'POST',
        body: JSON.stringify({
          newAppName: txNewAppName,
          newPlatform: txNewPlatform,
          newIdentifier: txNewIdentifier,
          certFingerprint: txCertFingerprint,
          allowedDomains: txAllowedDomains
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          reason: txReason,
          totpCode: txTotpCode || undefined,
          confirmTransfer: txConfirm,
        }),
      });
      setTransferModalOpen(false);
      setTxNewAppName('');
      setTxNewIdentifier('');
      setTxCertFingerprint('');
      setTxAllowedDomains('');
      setTxReason('');
      setTxTotpCode('');
      setTxConfirm(false);
      setBannerSuccess(
        res.mode === 'completed'
          ? `SDK license atomically transferred to '${res.newApp?.name}'. Previous app '${res.oldApp?.name}' is immediately deactivated.`
          : 'SDK transfer request submitted and awaiting INCORRUPT PRIVATE LIMITED approval.'
      );
      await loadWorkspaceData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Transfer failed';
      setBannerError(msg);
    } finally {
      setTxSubmitting(false);
    }
  };

  const handleReauthForTransfer = async () => {
    setBannerError('');
    try {
      await reauthenticateWithGoogle();
      const elig = await apiFetch<any>('/api/portal/applications/transfer-eligibility');
      setTransferEligibility(elig);
      setBannerSuccess('Identity re-verified. You may now confirm the SDK license transfer.');
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Re-authentication failed');
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBoundApp) {
      setBannerError('Bind an active application first.');
      return;
    }
    setBannerError('');
    try {
      const res = await apiFetch<any>('/api/portal/api-keys', {
        method: 'POST',
        body: JSON.stringify({
          appId: activeBoundApp.id,
          name: newKeyName,
          environment: newKeyEnv,
        }),
      });
      setRevealedKeyData({
        rawKey: res.rawKey,
        keyName: newKeyName,
        environment: newKeyEnv,
        appName: activeBoundApp.name,
      });
      setNewKeyName('');
      setBannerSuccess('Single active API key replaced and issued. Prior active key was revoked.');
      await loadWorkspaceData();
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Failed to create API key');
    }
  };

  const handleRenameKey = async (keyId: number) => {
    setBannerError('');
    try {
      await apiFetch(`/api/portal/api-keys/${keyId}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: renameKeyValue }),
      });
      setRenamingKeyId(null);
      setRenameKeyValue('');
      setBannerSuccess('API key label updated.');
      await loadWorkspaceData();
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Failed to rename API key');
    }
  };

  const handleRotateKey = async (k: any) => {
    setBannerError('');
    try {
      const res = await apiFetch<any>(`/api/portal/api-keys/${k.id}/rotate`, {
        method: 'POST',
      });
      setRevealedKeyData({
        rawKey: res.rawKey,
        keyName: k.name,
        environment: k.environment,
        appName: activeBoundApp?.name || k.appName || 'Application',
      });
      setBannerSuccess('API key rotated cleanly. Old key revoked immediately.');
      await loadWorkspaceData();
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Failed to rotate API key');
    }
  };

  const handleSubmitDeletionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTargetSession) return;
    setBannerError('');
    setDelSubmitting(true);
    try {
      const res = await apiFetch<any>('/api/portal/deletion-requests', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: deleteTargetSession.id,
          externalUserId: deleteTargetSession.externalUserId,
          reasonCode: delReasonCode,
          explanation: delExplanation,
          confirmed: delConfirmed,
        }),
      });
      setDeleteTargetSession(null);
      setDelExplanation('');
      setDelConfirmed(false);
      setBannerSuccess(
        `Deletion request ${res.request?.requestCode || ''} submitted to INCORRUPT PRIVATE LIMITED.`
      );
      await Promise.all([loadWorkspaceData(), loadVerifications()]);
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Failed to submit deletion request');
    } finally {
      setDelSubmitting(false);
    }
  };

  const handleScreenshotUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2.5 * 1024 * 1024) {
      setBannerError('Screenshot must be smaller than 2.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setScreenshotData(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerError('');
    try {
      await apiFetch('/api/portal/payments', {
        method: 'POST',
        body: JSON.stringify({
          planId: checkoutPlanId,
          paymentMethodId: checkoutMethodId,
          transactionRef: txRef,
          screenshotData,
        }),
      });
      setTxRef('');
      setScreenshotData('');
      setBannerSuccess('Manual payment proof submitted. Subscription activates after Owner verification.');
      await loadWorkspaceData();
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Payment submission failed');
    }
  };

  if (registrationReceipt) {
    const recPlan = registrationReceipt.plan;
    const isPaidPending = Boolean(registrationReceipt.requiresPaymentApproval);
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-6">
        <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-sm p-8 space-y-6">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <div className="text-xs font-mono text-emerald-600 uppercase font-semibold">Registration Complete</div>
              <h1 className="text-2xl font-bold mt-1 text-slate-900">Welcome, {registrationReceipt.company?.clientName || profile?.displayName}</h1>
              <p className="text-xs text-slate-500 mt-1">
                Your INCORRUPT FaceAuth SDK workspace is provisioned and linked to {profile?.email}.
              </p>
            </div>
            <button onClick={signOut} className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0">
              Sign Out
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-slate-500">Client ID · Company ID</div>
              <div className="font-mono font-semibold mt-1 text-slate-900 tabular-nums">
                {registrationReceipt.company?.clientCode} · {registrationReceipt.company?.companyCode}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-slate-500">Company & Bound App</div>
              <div className="font-semibold mt-1 text-slate-900">
                {registrationReceipt.company?.name} · {registrationReceipt.app?.name}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-slate-500">Selected Subscription Plan</div>
              <div className="font-semibold mt-1 text-slate-900">
                {recPlan?.name || 'Developer Sandbox'} ({isPaidPending ? 'Pending Payment Verification' : 'Active'})
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-slate-500">License Key & Status</div>
              <div className="font-mono mt-1 text-slate-900">
                {registrationReceipt.license?.licenseKey} ·{' '}
                <span className={isPaidPending ? 'text-amber-600 uppercase font-semibold' : 'text-emerald-600 uppercase font-semibold'}>
                  {registrationReceipt.license?.status}
                </span>
              </div>
            </div>
          </div>

          {registrationReceipt.initialApiKey && (
            <div className="p-4 rounded-lg bg-slate-950 text-slate-100 border border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-amber-400">Primary Development API Key (Save Now)</span>
                <button
                  type="button"
                  onClick={() => copyText('reg-init-key', registrationReceipt.initialApiKey)}
                  className="inline-flex items-center gap-1 text-blue-400 hover:underline"
                >
                  {copiedId === 'reg-init-key' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedId === 'reg-init-key' ? 'Copied' : 'Copy Key'}
                </button>
              </div>
              <div className="font-mono break-all select-all">{registrationReceipt.initialApiKey}</div>
            </div>
          )}

          {isPaidPending && (
            <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <strong>Paid Plan Payment Verification Required:</strong> Because you selected a commercial paid plan ({recPlan?.name}), your subscription and production license remain <strong>pending</strong> until you submit your manual payment reference and receipt in Billing and INCORRUPT PRIVATE LIMITED approves it.
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            {isPaidPending && (
              <button
                type="button"
                onClick={() => {
                  if (recPlan?.id) setCheckoutPlanId(recPlan.id);
                  setRegistrationReceipt(null);
                  setTab('billing');
                }}
                className="px-4 py-2.5 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-lg"
              >
                Submit Payment Proof in Billing
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setRegistrationReceipt(null);
                setTab('overview');
              }}
              className="px-5 py-2.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
            >
              Enter Client Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!activeCompany) {
    const selectedOnboardingPlan = plans.find((p) => p.id === regPlanId) || null;
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 py-10 px-4 sm:px-6">
        <div className="w-full max-w-4xl mx-auto bg-white border border-slate-200 rounded-xl shadow-sm p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <h1 className="text-xl font-bold text-slate-900">Complete Client & Company Registration</h1>
              <p className="text-xs text-slate-500 mt-1">
                Verified Google Account: <span className="font-mono text-slate-800">{profile?.email}</span>
              </p>
            </div>
            <button onClick={signOut} className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0">
              Sign Out
            </button>
          </div>

          {bannerError && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {bannerError}
            </div>
          )}

          <form onSubmit={handleRegisterCompany} className="space-y-6 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Client Full Name *
                </label>
                <input
                  required
                  value={regClientName}
                  onChange={(e) => setRegClientName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Company / Organization Name *
                </label>
                <input
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Acme Biometrics Pvt. Ltd."
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Primary Application Name *
                </label>
                <input
                  required
                  value={regAppName}
                  onChange={(e) => setRegAppName(e.target.value)}
                  placeholder="Acme Workforce Attendance"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Verified Email Address (Google Identity)
                </label>
                <input
                  type="email"
                  readOnly
                  value={profile?.email || ''}
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-100 text-slate-600 border border-slate-200 rounded-lg cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Mobile Number *
                </label>
                <div className="flex gap-2">
                  <select
                    value={regCountryCode}
                    onChange={(e) => setRegCountryCode(e.target.value)}
                    aria-label="Mobile Country Calling Code"
                    className="w-40 px-2 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                  >
                    {DIAL_CODE_OPTIONS.map((opt) => (
                      <option key={opt.dialCode} value={opt.dialCode}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    type="tel"
                    value={regMobile}
                    onChange={(e) => setRegMobile(e.target.value.replace(/\D/g, '').slice(0, 15))}
                    placeholder="9876543210"
                    className="flex-1 px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Country *
                </label>
                <select
                  required
                  value={regCountry}
                  onChange={(e) => {
                    const chosen = e.target.value;
                    setRegCountry(chosen);
                    const matched = findCountryByName(chosen);
                    if (matched) setRegCountryCode(matched.dialCode);
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                >
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.name}>
                      {c.name} ({c.dialCode})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  GST Number <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  value={regGst}
                  onChange={(e) => setRegGst(e.target.value.toUpperCase())}
                  placeholder="Optional 15-character GSTIN"
                  maxLength={15}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Company Website <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  value={regWebsite}
                  onChange={(e) => setRegWebsite(e.target.value)}
                  placeholder="https://company.example"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Primary SDK Platform *
                </label>
                <select
                  value={regPlatform}
                  onChange={(e) => setRegPlatform(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                >
                  <option value="web">Web (Browser SDK)</option>
                  <option value="android">Android</option>
                  <option value="ios">iOS</option>
                  <option value="flutter">Flutter</option>
                  <option value="react-native">React Native</option>
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  {regPlatform === 'web' ? 'Primary Web Domain' : 'Package / Bundle ID'} <span className="text-slate-400 font-normal">(Explicit Allowlist)</span>
                </label>
                <input
                  value={regAppIdentifier}
                  onChange={(e) => setRegAppIdentifier(e.target.value)}
                  placeholder={regPlatform === 'web' ? 'app.company.example (defaults to website/origin)' : 'com.company.workforce'}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>

              {regPlatform === 'web' && (
                <div className="md:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">
                    Allowed Web Domains / Origins <span className="text-slate-400 font-normal">(Comma-separated exact domains; wildcards like * are rejected)</span>
                  </label>
                  <input
                    value={regAllowedDomains}
                    onChange={(e) => setRegAllowedDomains(e.target.value)}
                    placeholder="app.company.example, https://auth.company.example"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
              )}
            </div>

            {/* Subscription Plan Selector */}
            <div className="space-y-3 pt-2 border-t border-slate-200">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Select Subscription Plan *</h2>
                <p className="text-slate-500 mt-0.5">
                  Free Sandbox activates immediately. Paid plans require manual payment verification before production activation.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {plans.map((p) => {
                  const selected = regPlanId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setRegPlanId(p.id)}
                      className={`text-left p-4 rounded-xl border transition-colors ${
                        selected
                          ? 'border-blue-600 bg-blue-50/70'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-bold text-sm text-slate-900">{p.name}</span>
                        <span className="font-mono text-[11px] text-slate-500 capitalize">
                          {p.billingCycle.replace('_', '-')}
                        </span>
                      </div>
                      <div className="mt-1.5 font-mono tabular-nums text-lg font-bold text-slate-900">
                        {p.priceCents === 0 ? 'Free' : `$${(p.priceCents / 100).toFixed(0)} ${p.currency}`}
                      </div>
                      <div className="mt-2 space-y-0.5 font-mono tabular-nums text-[11px] text-slate-600">
                        <div>{p.apiLimitMonthly.toLocaleString()} API req · {p.authLimitMonthly.toLocaleString()} verifs</div>
                        <div>{(p.enrollmentLimitMonthly || p.authLimitMonthly).toLocaleString()} enrolls · {p.deviceLimit} devices</div>
                        <div>{p.gpsEnabled ? 'GPS' : 'No GPS'} · {p.livenessEnabled ? 'Liveness' : 'No Liveness'}</div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedOnboardingPlan && selectedOnboardingPlan.priceCents > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                  Selected paid tier <strong>{selectedOnboardingPlan.name}</strong> creates a pending subscription and pending license until manual payment verification is approved.
                </div>
              )}
            </div>

            {/* Terms & Conditions */}
            <div className="space-y-2 pt-2 border-t border-slate-200">
              <div className="flex items-center justify-between">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={regTermsAccepted}
                    onChange={(e) => setRegTermsAccepted(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    I accept the{' '}
                    <strong className="text-slate-900">
                      INCORRUPT PRIVATE LIMITED FaceAuth SDK Commercial Terms & Conditions (v1.0)
                    </strong>
                    , single-active-application license binding policy, and biometric retention governance.
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowTermsSummary((s) => !s)}
                  className="text-blue-600 hover:underline shrink-0 ml-3"
                >
                  {showTermsSummary ? 'Hide Summary' : 'Read Summary'}
                </button>
              </div>
              {showTermsSummary && (
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 space-y-1">
                  <div>1. One client account binds to one subscription, one license, and one active application at a time (transferable via SDK Transfer).</div>
                  <div>2. Facial embeddings are AES-256-GCM encrypted and subject to configurable retention & formal erasure requests.</div>
                  <div>3. Paid subscriptions and production keys activate exclusively after independent manual payment verification.</div>
                </div>
              )}
            </div>

            <button
              disabled={regSubmitting || !regTermsAccepted}
              className="w-full py-2.5 text-sm font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg transition-colors"
            >
              {regSubmitting ? 'Provisioning Company Workspace...' : 'Complete Registration & Provision Workspace'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const activeSub = subscriptions.find((s) => s.status === 'active') || subscriptions[0];
  const primaryLicense = licenses[0] || transferEligibility?.license || null;
  const activeKey = apiKeys.find((k) => k.status === 'active') || null;
  const selectedMethod = paymentMethods.find((m) => m.id === checkoutMethodId);
  const selectedPlan = plans.find((p) => p.id === checkoutPlanId);
  const unreadNotifs = notifications.filter((n) => !n.isRead).length;

  const navItems: Array<{ id: PortalTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'apps', label: 'Bound App & Transfer', icon: <AppWindow className="w-4 h-4" /> },
    { id: 'keys', label: 'License & API Key', icon: <KeyRound className="w-4 h-4" /> },
    { id: 'tester', label: 'FaceAuth Testing Lab', icon: <ScanFace className="w-4 h-4" /> },
    { id: 'verifications', label: 'Verifications & Deletions', icon: <History className="w-4 h-4" /> },
    { id: 'billing', label: 'Billing & Payments', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'logs', label: 'Devices & Security', icon: <Activity className="w-4 h-4" /> },
    { id: 'privacy', label: 'Biometrics & Retention', icon: <ShieldAlert className="w-4 h-4" /> },
    { id: 'docs', label: 'SDKs & Docs', icon: <Download className="w-4 h-4" /> },
    { id: 'support', label: 'Support & Account', icon: <LifeBuoy className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 shrink-0 bg-white border-r border-slate-200 flex flex-col justify-between p-4 transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          <div className="px-2 pb-4 border-b border-slate-200">
            <div className="flex items-center justify-between gap-2">
              <button onClick={onViewLanding} className="text-base font-bold tracking-tight text-left text-slate-900">
                INCORRUPT FaceAuth
              </button>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="lg:hidden p-1 text-slate-500 hover:text-slate-900"
                aria-label="Close navigation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Client Workspace</div>
            <div className="mt-2">
              <select
                value={activeCompany.id}
                onChange={(e) => setActiveCompanyId(Number(e.target.value))}
                className="w-full text-xs px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <nav className="mt-4 space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  setTab(item.id);
                  setMobileNavOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  tab === item.id
                    ? 'bg-blue-50 text-blue-700 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="pt-4 border-t border-slate-200 space-y-2">
          <div className="flex items-center justify-between px-2 py-1 text-xs text-slate-500">
            <span className="truncate">{profile?.email}</span>
            <button onClick={signOut} title="Sign Out" className="hover:text-red-600 shrink-0">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs text-slate-500 truncate">
              Client Portal / <span className="font-semibold text-slate-900 capitalize">{tab}</span>
              <span className="mx-2 hidden sm:inline" aria-hidden="true">·</span>
              <span className="hidden sm:inline">Plan: {activeSub?.plan?.name || 'Developer Sandbox'}</span>
              {activeBoundApp && (
                <>
                  <span className="mx-2 hidden md:inline" aria-hidden="true">·</span>
                  <span className="hidden md:inline">Bound App: <strong className="text-slate-800">{activeBoundApp.name}</strong></span>
                </>
              )}
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => setTab('support')}
              className="inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              <span className="font-mono tabular-nums">{unreadNotifs}</span>
            </button>
          </div>
        </header>

        <main className="p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-6">
          {activeCompany.status === 'suspended' && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-bold uppercase">Account Suspended · Protected Operations Disabled</div>
                <p className="mt-0.5">
                  {activeCompany.statusReason || 'Your company workspace is currently suspended. SDK verification and protected configurations are paused, while Billing, Notifications, and Support remain available.'}
                </p>
              </div>
              <button
                onClick={() => setTab('support')}
                className="px-3 py-1.5 font-semibold bg-amber-700 text-white rounded-lg whitespace-nowrap shrink-0"
              >
                Contact Support
              </button>
            </div>
          )}

          {activeSub?.status === 'pending' && activeCompany.status === 'active' && (
            <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-950 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-bold">Paid Subscription Pending Manual Verification</div>
                <p className="mt-0.5">
                  Plan <strong>{activeSub?.plan?.name}</strong> is awaiting payment proof approval. Submit your transaction ID and receipt in Billing to activate full access.
                </p>
              </div>
              <button
                onClick={() => {
                  if (activeSub?.planId) setCheckoutPlanId(activeSub.planId);
                  setTab('billing');
                }}
                className="px-3 py-1.5 font-semibold bg-blue-600 text-white rounded-lg whitespace-nowrap shrink-0"
              >
                Go to Billing & Payment Proof
              </button>
            </div>
          )}

          {bannerError && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center justify-between">
              <span>{bannerError}</span>
              <button onClick={() => setBannerError('')} aria-label="Dismiss error"><X className="w-3.5 h-3.5" /></button>
            </div>
          )}
          {bannerSuccess && (
            <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 flex items-center justify-between">
              <span>{bannerSuccess}</span>
              <button onClick={() => setBannerSuccess('')} aria-label="Dismiss message"><X className="w-3.5 h-3.5" /></button>
            </div>
          )}

          {revealedKeyData && (
            <ApiKeyModal
              rawKey={revealedKeyData.rawKey}
              keyName={revealedKeyData.keyName}
              environment={revealedKeyData.environment}
              appName={revealedKeyData.appName}
              onClose={() => setRevealedKeyData(null)}
            />
          )}

          {/* Transfer SDK Modal */}
          {transferModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
              <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden max-h-[92vh] overflow-y-auto">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Transfer SDK License to Another Application</h3>
                    <p className="text-xs text-slate-500 mt-0.5">Atomic License & API Credential Re-binding</p>
                  </div>
                  <button onClick={() => setTransferModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleExecuteTransfer} className="p-6 space-y-4 text-xs">
                  {activeBoundApp && (
                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                      <div className="font-semibold text-slate-700">Currently Bound Application (Will Be Deactivated)</div>
                      <div className="font-mono tabular-nums text-slate-600">
                        ID #{activeBoundApp.id} · {activeBoundApp.name} · {activeBoundApp.primaryPlatform} · {activeBoundApp.bundleId}
                      </div>
                    </div>
                  )}

                  <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-amber-900">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                    <div>
                      <strong>Immediate Access Revocation:</strong> Once confirmed, your previous application immediately loses SDK verification access and all prior offline tokens are invalidated. Subscription expiry and consumed monthly quota carry forward without reset.
                    </div>
                  </div>

                  {transferEligibility && !transferEligibility.recentAuthValid && (
                    <div className="p-3.5 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between gap-3">
                      <span className="text-blue-900">
                        Security Policy: Confirm your identity before transferring your active SDK binding.
                      </span>
                      <button
                        type="button"
                        onClick={handleReauthForTransfer}
                        className="px-3 py-1.5 font-semibold bg-blue-600 text-white rounded-lg whitespace-nowrap shrink-0"
                      >
                        Re-authenticate with Google
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">New Application Name *</label>
                      <input
                        required
                        value={txNewAppName}
                        onChange={(e) => setTxNewAppName(e.target.value)}
                        placeholder="e.g. Acme Workforce v2"
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">Primary Platform *</label>
                      <select
                        value={txNewPlatform}
                        onChange={(e) => setTxNewPlatform(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      >
                        <option value="web">Web</option>
                        <option value="android">Android</option>
                        <option value="ios">iOS</option>
                        <option value="flutter">Flutter</option>
                        <option value="react-native">React Native</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">
                        Application Identity * (Domain / Package / Bundle ID)
                      </label>
                      <input
                        required
                        value={txNewIdentifier}
                        onChange={(e) => setTxNewIdentifier(e.target.value)}
                        placeholder={txNewPlatform === 'web' ? 'auth.acme.example' : 'com.acme.workforce'}
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">
                        Signing Certificate Fingerprint (Optional SHA-256)
                      </label>
                      <input
                        value={txCertFingerprint}
                        onChange={(e) => setTxCertFingerprint(e.target.value)}
                        placeholder="SHA256 fingerprint for mobile enforcement"
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">
                        Allowed Domains / Origins (comma-separated)
                      </label>
                      <input
                        value={txAllowedDomains}
                        onChange={(e) => setTxAllowedDomains(e.target.value)}
                        placeholder="app.acme.example, https://auth.acme.example"
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">Transfer Reason</label>
                      <input
                        value={txReason}
                        onChange={(e) => setTxReason(e.target.value)}
                        placeholder="Migrating to new mobile bundle ID"
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>

                  {transferEligibility?.totpEnabled && (
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">2FA Authenticator Code</label>
                      <input
                        value={txTotpCode}
                        onChange={(e) => setTxTotpCode(e.target.value)}
                        placeholder="6-digit TOTP code"
                        className="w-48 px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  )}

                  <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={txConfirm}
                      onChange={(e) => setTxConfirm(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      I understand that <strong>{activeBoundApp?.name || 'the previous application'}</strong> will immediately lose SDK authorization and my single API key + license will transfer exclusively to <strong>{txNewAppName || 'the new application'}</strong>.
                    </span>
                  </label>

                  <div className="flex justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setTransferModalOpen(false)}
                      className="px-4 py-2 font-medium border border-slate-300 rounded-lg whitespace-nowrap shrink-0"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={txSubmitting || !txConfirm}
                      className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg whitespace-nowrap shrink-0"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      {txSubmitting ? 'Executing Atomic Transfer...' : 'Confirm & Transfer SDK'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Deletion Request Modal */}
          {deleteTargetSession && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
              <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Request Biometric Verification Deletion</h3>
                    <p className="text-xs font-mono text-slate-500 mt-0.5">
                      User: {deleteTargetSession.externalUserId} · Request: {deleteTargetSession.requestId || `#${deleteTargetSession.id}`}
                    </p>
                  </div>
                  <button onClick={() => setDeleteTargetSession(null)} className="text-slate-400 hover:text-slate-700">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSubmitDeletionRequest} className="p-6 space-y-4 text-xs">
                  <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                    Once approved by INCORRUPT PRIVATE LIMITED, matching encrypted face templates for <strong>{deleteTargetSession.externalUserId}</strong> are permanently erased and sensitive GPS/IP session telemetry is scrubbed. Billing and API usage counters remain unchanged.
                  </div>

                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Deletion Reason *</label>
                    <select
                      value={delReasonCode}
                      onChange={(e) => setDelReasonCode(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    >
                      {DELETION_REASONS.map((r) => (
                        <option key={r.code} value={r.code}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-medium text-slate-600 mb-1">
                      Additional Context {delReasonCode === 'other' ? '(Required)' : '(Optional)'}
                    </label>
                    <textarea
                      required={delReasonCode === 'other'}
                      rows={3}
                      value={delExplanation}
                      onChange={(e) => setDelExplanation(e.target.value)}
                      placeholder="Provide details for compliance audit trail..."
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={delConfirmed}
                      onChange={(e) => setDelConfirmed(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>I confirm this erasure request is irreversible once executed by INCORRUPT PRIVATE LIMITED.</span>
                  </label>

                  <div className="flex justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setDeleteTargetSession(null)}
                      className="px-4 py-2 font-medium border border-slate-300 rounded-lg whitespace-nowrap shrink-0"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={delSubmitting || !delConfirmed}
                      className="px-4 py-2 font-semibold bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-lg whitespace-nowrap shrink-0"
                    >
                      {delSubmitting ? 'Submitting...' : 'Submit Deletion Request'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
                  <div className="text-xs text-slate-500">Bound Application</div>
                  <div className="mt-1 text-lg font-bold truncate text-slate-900">
                    {activeBoundApp?.name || 'None Bound'}
                  </div>
                  <div className="mt-1 text-xs font-mono text-slate-500 truncate">
                    {activeBoundApp ? `${activeBoundApp.primaryPlatform} · ${activeBoundApp.bundleId}` : '1 active app allowed'}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
                  <div className="text-xs text-slate-500">Monthly API Calls</div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {(analytics?.totals?.apiCalls ?? 0).toLocaleString()}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                    Quota: {(primaryLicense?.apiLimitMonthly ?? activeSub?.plan?.apiLimitMonthly ?? 5000).toLocaleString()}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
                  <div className="text-xs text-slate-500">Face Verifications</div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {analytics?.totals?.authSuccess ?? 0} passed · {analytics?.totals?.authFail ?? 0} failed
                  </div>
                  <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                    {analytics?.totals?.enrolledFaces ?? 0} / {(primaryLicense?.enrollmentLimitMonthly ?? activeSub?.plan?.enrollmentLimitMonthly ?? 1000).toLocaleString()} enrolled · {duplicateAlerts.length} dup
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
                  <div className="text-xs text-slate-500">Active Devices & Key</div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {analytics?.totals?.devices ?? devices.length} / {primaryLicense?.deviceLimit ?? 15}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 font-mono truncate">
                    {activeKey ? `${activeKey.keyPrefix}... (${activeKey.environment})` : 'No active API key'} · {activeCompany.clientCode || `CLT-${1000 + activeCompany.id}`}
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <h2 className="text-base font-semibold text-slate-900">Recent Authentication Sessions</h2>
                  <div className="flex items-center gap-4">
                    <button onClick={() => setTab('verifications')} className="text-xs font-medium text-slate-600 hover:underline whitespace-nowrap shrink-0">
                      Full History & Deletions
                    </button>
                    <button onClick={() => setTab('tester')} className="text-xs font-medium text-blue-600 hover:underline whitespace-nowrap shrink-0">
                      Open Live FaceAuth Tester
                    </button>
                  </div>
                </div>
                {analytics?.recentSessions?.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2.5 pr-4">User ID</th>
                          <th className="py-2.5 pr-4">Type</th>
                          <th className="py-2.5 pr-4">Similarity</th>
                          <th className="py-2.5 pr-4">Liveness</th>
                          <th className="py-2.5 pr-4">GPS</th>
                          <th className="py-2.5 pr-4">Status</th>
                          <th className="py-2.5">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {analytics.recentSessions.slice(0, 8).map((s: any) => (
                          <tr key={s.id}>
                            <td className="py-2.5 pr-4">{s.externalUserId}</td>
                            <td className="py-2.5 pr-4">{s.sessionType}</td>
                            <td className="py-2.5 pr-4">
                              {s.similarityScore !== null ? `${(s.similarityScore * 100).toFixed(1)}%` : '—'}
                            </td>
                            <td className="py-2.5 pr-4">{s.livenessPassed ? 'Passed' : 'Failed'}</td>
                            <td className="py-2.5 pr-4">{s.gpsStatus || (s.gpsPassed ? 'captured' : 'blocked')}</td>
                            <td className={`py-2.5 pr-4 font-semibold ${s.status === 'passed' ? 'text-emerald-600' : 'text-red-600'}`}>
                              {s.status} {s.errorCode ? `(${s.errorCode})` : ''}
                            </td>
                            <td className="py-2.5 text-slate-500">{new Date(s.createdAt).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    No biometric sessions recorded yet. Open Live FaceAuth Tester to run enrollment & verification.
                  </p>
                )}
              </div>
            </div>
          )}

          {tab === 'apps' && (
            <div className="space-y-6">
              {activeBoundApp ? (
                <>
                  {/* Currently Bound Application Card */}
                  <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <div className="text-xs font-medium text-emerald-600 uppercase tracking-wide">
                          Single Active Bound Application · Active License Binding
                        </div>
                        <h2 className="text-xl font-bold mt-1 text-slate-900">{activeBoundApp.name}</h2>
                        <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                          App ID #{activeBoundApp.id} · Platform: {activeBoundApp.primaryPlatform} · Identity: {activeBoundApp.bundleId}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          onClick={() => startEditApp(activeBoundApp)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" /> Configure Policy
                        </button>
                        <button
                          disabled={transferEligibility && !transferEligibility.eligible}
                          onClick={() => setTransferModalOpen(true)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg whitespace-nowrap shrink-0"
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5" /> TRANSFER SDK
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-200 text-xs">
                      <div>
                        <div className="text-slate-500">Binding Date</div>
                        <div className="font-mono mt-0.5 text-slate-900">{new Date(activeBoundApp.boundAt || activeBoundApp.createdAt).toLocaleString()}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">License Key & Status</div>
                        <div className="font-mono mt-0.5 text-slate-900">
                          {primaryLicense?.licenseKey || '—'} · <span className="text-emerald-600 uppercase">{primaryLicense?.status || 'active'}</span>
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Duplicate Protection</div>
                        <div className="font-mono mt-0.5 text-slate-900">
                          {activeBoundApp.duplicateDetectionEnabled !== false ? `Enabled (>= ${((activeBoundApp.duplicateThreshold ?? 0.88) * 100).toFixed(0)}%)` : 'Disabled'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Transfers Used</div>
                        <div className="font-mono tabular-nums mt-0.5 text-slate-900">
                          {transferEligibility?.transferCount ?? primaryLicense?.transferCount ?? 0} / {transferEligibility?.maxTransferCount ?? primaryLicense?.maxTransferCount ?? 5}
                          {transferEligibility?.inCooldown ? ' (Cooldown active)' : ''}
                        </div>
                      </div>
                    </div>

                    {transferEligibility?.hasPendingRequest && (
                      <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                        An SDK transfer request is currently pending INCORRUPT PRIVATE LIMITED approval.
                      </div>
                    )}
                    {transferEligibility?.inCooldown && transferEligibility?.cooldownEndsAt && (
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                        Transfer cooldown active until <span className="font-mono">{new Date(transferEligibility.cooldownEndsAt).toLocaleString()}</span>.
                      </div>
                    )}
                  </div>

                  {/* Multi-Platform Registrations Under Single Bound App */}
                  <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-4">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">Registered Platform Identifiers (Single Bound App)</h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        One logical application can authorize Web origins, Android packages, iOS bundles, Flutter, and React Native clients under the same bound license.
                      </p>
                    </div>

                    <form onSubmit={handleRegisterPlatform} className="grid grid-cols-1 md:grid-cols-5 gap-3">
                      <select
                        value={regPlatType}
                        onChange={(e) => setRegPlatType(e.target.value)}
                        className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      >
                        <option value="web">Web</option>
                        <option value="android">Android</option>
                        <option value="ios">iOS</option>
                        <option value="flutter">Flutter</option>
                        <option value="react-native">React Native</option>
                      </select>
                      <input
                        required
                        value={regPlatIdentifier}
                        onChange={(e) => setRegPlatIdentifier(e.target.value)}
                        placeholder={regPlatType === 'web' ? 'Domain (app.acme.com)' : 'Package / Bundle ID'}
                        className="px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                      <input
                        value={regPlatCert}
                        onChange={(e) => setRegPlatCert(e.target.value)}
                        placeholder="SHA-256 Cert (optional)"
                        className="px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                      <input
                        value={regPlatOrigins}
                        onChange={(e) => setRegPlatOrigins(e.target.value)}
                        placeholder="Allowed origins (comma-sep)"
                        className="px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                      <button className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg whitespace-nowrap shrink-0">
                        <Plus className="w-3.5 h-3.5" /> Add Platform
                      </button>
                    </form>

                    {activeBoundApp.registeredPlatforms?.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 text-slate-500">
                            <tr>
                              <th className="py-2 pr-4">Platform</th>
                              <th className="py-2 pr-4">App Identifier</th>
                              <th className="py-2 pr-4">Cert Fingerprint</th>
                              <th className="py-2 text-right">Remove</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-mono">
                            {activeBoundApp.registeredPlatforms.map((rp: any) => (
                              <tr key={rp.id}>
                                <td className="py-2 pr-4 font-sans capitalize font-medium">{rp.platform}</td>
                                <td className="py-2 pr-4">{rp.appIdentifier}</td>
                                <td className="py-2 pr-4 text-slate-500">{rp.certFingerprint || '—'}</td>
                                <td className="py-2 text-right">
                                  <button
                                    onClick={async () => {
                                      await apiFetch(`/api/portal/apps/${activeBoundApp.id}/platforms/${rp.id}`, {
                                        method: 'DELETE',
                                      });
                                      await loadWorkspaceData();
                                    }}
                                    className="text-red-600 hover:underline font-sans"
                                  >
                                    Remove
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <form
                  onSubmit={handleBindInitialApp}
                  className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-4"
                >
                  <h2 className="text-base font-semibold text-slate-900">Bind Initial Application</h2>
                  <p className="text-xs text-slate-500">
                    One account license binds to one active application at a time. You can transfer it later via Transfer SDK.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <input
                      required
                      value={newAppName}
                      onChange={(e) => setNewAppName(e.target.value)}
                      placeholder="Application Name"
                      className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                    <select
                      value={newAppPlatform}
                      onChange={(e) => setNewAppPlatform(e.target.value)}
                      className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    >
                      <option value="web">Web</option>
                      <option value="android">Android</option>
                      <option value="ios">iOS</option>
                      <option value="flutter">Flutter</option>
                      <option value="react-native">React Native</option>
                    </select>
                    <input
                      required
                      value={newAppBundle}
                      onChange={(e) => setNewAppBundle(e.target.value)}
                      placeholder="Bundle / Package / Domain"
                      className="px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                    <select
                      value={newAppLiveness}
                      onChange={(e) => setNewAppLiveness(e.target.value as any)}
                      className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    >
                      <option value="layered">Liveness: Layered</option>
                      <option value="active">Liveness: Active</option>
                      <option value="passive">Liveness: Passive</option>
                    </select>
                  </div>
                  {newAppPlatform === 'web' && (
                    <input
                      value={newAppAllowedDomains}
                      onChange={(e) => setNewAppAllowedDomains(e.target.value)}
                      placeholder="Allowed Web Domains / Origins (comma-separated exact hostnames, no * wildcards)"
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <label className="inline-flex items-center gap-2">
                      <input type="checkbox" checked={newAppGpsEnabled} onChange={(e) => setNewAppGpsEnabled(e.target.checked)} />
                      GPS Enabled
                    </label>
                    <label className="inline-flex items-center gap-2">
                      <input type="checkbox" disabled={!newAppGpsEnabled} checked={newAppGpsEnabled && newAppGps} onChange={(e) => setNewAppGps(e.target.checked)} />
                      GPS Required
                    </label>
                    <select
                      value={newAppVoiceLang}
                      onChange={(e) => setNewAppVoiceLang(e.target.value as any)}
                      className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    >
                      <option value="en">Voice: English</option>
                      <option value="hi">Voice: Hindi</option>
                      <option value="hinglish">Voice: Hinglish</option>
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min="0.5"
                      max="0.98"
                      value={newAppThreshold}
                      onChange={(e) => setNewAppThreshold(e.target.value)}
                      className="w-24 px-2.5 py-1.5 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <button className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg whitespace-nowrap shrink-0">
                    <Plus className="w-3.5 h-3.5" /> Bind Initial Application
                  </button>
                </form>
              )}

              {editingApp && (
                <form
                  onSubmit={handleSaveAppPolicy}
                  className="bg-white border border-blue-300 rounded-xl shadow-xs p-6 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-slate-900">Configure Application Policy — {editingApp.name}</h3>
                    <button
                      type="button"
                      onClick={() => setEditingApp(null)}
                      className="text-xs text-slate-500 hover:text-slate-800 inline-flex items-center gap-1"
                    >
                      <X className="w-4 h-4" /> Close
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">App Name</label>
                      <input
                        required
                        value={editAppName}
                        onChange={(e) => setEditAppName(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Primary Bundle / Domain ID</label>
                      <input
                        value={editAppBundle}
                        onChange={(e) => setEditAppBundle(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Liveness Mode</label>
                      <select
                        value={editAppLiveness}
                        onChange={(e) => setEditAppLiveness(e.target.value as any)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      >
                        <option value="layered">Layered</option>
                        <option value="active">Active</option>
                        <option value="passive">Passive</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Status</label>
                      <select
                        value={editAppStatus}
                        onChange={(e) => setEditAppStatus(e.target.value as any)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      >
                        <option value="active">Active</option>
                        <option value="disabled">Disabled</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-500 mb-1">
                      Allowed Web Domains / Origins (Exact hostnames or origins, comma-separated; wildcards * prohibited)
                    </label>
                    <input
                      value={editAppAllowedDomains}
                      onChange={(e) => setEditAppAllowedDomains(e.target.value)}
                      placeholder="app.company.example, https://auth.company.example"
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
                    <label className="inline-flex items-center gap-2 text-xs py-2">
                      <input type="checkbox" checked={editAppGpsEnabled} onChange={(e) => setEditAppGpsEnabled(e.target.checked)} />
                      GPS Enabled
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs py-2">
                      <input type="checkbox" disabled={!editAppGpsEnabled} checked={editAppGpsEnabled && editAppGpsRequired} onChange={(e) => setEditAppGpsRequired(e.target.checked)} />
                      GPS Required
                    </label>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Geofence Lat</label>
                      <input type="number" step="any" disabled={!editAppGpsEnabled} value={editAppLat} onChange={(e) => setEditAppLat(e.target.value)} className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Geofence Lng</label>
                      <input type="number" step="any" disabled={!editAppGpsEnabled} value={editAppLng} onChange={(e) => setEditAppLng(e.target.value)} className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Radius (m)</label>
                      <input type="number" min="10" disabled={!editAppGpsEnabled} value={editAppRadius} onChange={(e) => setEditAppRadius(e.target.value)} className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Max GPS Accuracy (m)</label>
                      <input type="number" min="10" disabled={!editAppGpsEnabled} value={editAppAccuracy} onChange={(e) => setEditAppAccuracy(e.target.value)} className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Voice Guidance Language</label>
                      <select
                        value={editAppVoiceLang}
                        onChange={(e) => setEditAppVoiceLang(e.target.value as any)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      >
                        <option value="en">English</option>
                        <option value="hi">Hindi</option>
                        <option value="hinglish">Hinglish</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Match Similarity Threshold</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.5"
                        max="0.98"
                        value={editAppThreshold}
                        onChange={(e) => setEditAppThreshold(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs py-2">
                      <input type="checkbox" checked={editAppDupEnabled} onChange={(e) => setEditAppDupEnabled(e.target.checked)} />
                      1:N Duplicate Face Detection
                    </label>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Duplicate Threshold (0.60–0.98)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.6"
                        max="0.98"
                        disabled={!editAppDupEnabled}
                        value={editAppDupThreshold}
                        onChange={(e) => setEditAppDupThreshold(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="text-xs text-slate-500 mb-2">Active Liveness Challenge Sequence</div>
                    <div className="flex flex-wrap gap-2">
                      {CHALLENGE_OPTIONS.map((ch) => {
                        const active = editAppChallenges.includes(ch);
                        return (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => toggleChallengeItem(editAppChallenges, ch, setEditAppChallenges)}
                            className={`px-2.5 py-1 text-xs font-mono rounded-lg border transition-colors ${
                              active
                                ? 'bg-blue-50 border-blue-500 text-blue-700'
                                : 'border-slate-300 text-slate-500 hover:bg-slate-50'
                            }`}
                          >
                            {ch}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <button className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 whitespace-nowrap shrink-0">
                      Save Application Policy
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingApp(null)}
                      className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg whitespace-nowrap shrink-0"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {/* Transfer History */}
              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6">
                <h3 className="text-base font-semibold mb-4 text-slate-900">SDK License Transfer History</h3>
                {transfers.length === 0 ? (
                  <p className="text-xs text-slate-500">No SDK license transfers recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2.5 pr-4">From Application</th>
                          <th className="py-2.5 pr-4">To Application</th>
                          <th className="py-2.5 pr-4">Reason</th>
                          <th className="py-2.5 pr-4">Status</th>
                          <th className="py-2.5">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {transfers.map((tx) => (
                          <tr key={tx.id}>
                            <td className="py-2.5 pr-4">
                              <div className="font-medium text-slate-900">{tx.oldAppName}</div>
                              <div className="font-mono text-slate-500">{tx.oldPlatform} · {tx.oldIdentifier}</div>
                            </td>
                            <td className="py-2.5 pr-4">
                              <div className="font-medium text-slate-900">{tx.newAppName}</div>
                              <div className="font-mono text-slate-500">{tx.newPlatform} · {tx.newIdentifier}</div>
                            </td>
                            <td className="py-2.5 pr-4 text-slate-600">{tx.reason}</td>
                            <td className={`py-2.5 pr-4 font-mono uppercase font-semibold ${
                              tx.status === 'completed' ? 'text-emerald-600' : tx.status === 'rejected' ? 'text-red-600' : 'text-amber-600'
                            }`}>
                              {tx.status}
                            </td>
                            <td className="py-2.5 font-mono tabular-nums text-slate-500">
                              {new Date(tx.createdAt).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Historical Deactivated Applications */}
              {apps.some((a) => !a.isActiveBinding) && (
                <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6">
                  <h3 className="text-base font-semibold mb-3 text-slate-900">Historical Deactivated Applications</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-4">Application</th>
                          <th className="py-2 pr-4">Platform & Identity</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2">Unbound At</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono">
                        {apps
                          .filter((a) => !a.isActiveBinding)
                          .map((a) => (
                            <tr key={a.id} className="text-slate-500">
                              <td className="py-2 pr-4 font-sans">{a.name}</td>
                              <td className="py-2 pr-4">{a.primaryPlatform} · {a.bundleId}</td>
                              <td className="py-2 pr-4 uppercase">{a.status}</td>
                              <td className="py-2">{a.unboundAt ? new Date(a.unboundAt).toLocaleString() : '—'}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'keys' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6">
                <h2 className="text-base font-semibold mb-4 text-slate-900">Single Active License</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2.5 pr-4">Bound Application</th>
                        <th className="py-2.5 pr-4">License Key</th>
                        <th className="py-2.5 pr-4">Tier</th>
                        <th className="py-2.5 pr-4">Quotas (API / Devices / Transfers)</th>
                        <th className="py-2.5 pr-4">Status</th>
                        <th className="py-2.5 text-right">Offline Entitlement</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {licenses.map((l) => (
                        <tr key={l.id}>
                          <td className="py-3 pr-4 font-sans font-medium text-slate-900">{l.appName}</td>
                          <td className="py-3 pr-4">
                            <button
                              onClick={() => copyText(`lic-${l.id}`, l.licenseKey)}
                              className="inline-flex items-center gap-1.5 hover:text-blue-600"
                            >
                              {l.licenseKey}
                              {copiedId === `lic-${l.id}` ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                            </button>
                          </td>
                          <td className="py-3 pr-4 uppercase">{l.tier}</td>
                          <td className="py-3 pr-4">
                            {l.apiLimitMonthly.toLocaleString()} / {l.deviceLimit} / {l.transferCount ?? 0} of {l.maxTransferCount ?? 5}
                          </td>
                          <td className={`py-3 pr-4 font-semibold uppercase ${l.status === 'active' ? 'text-emerald-600' : 'text-red-600'}`}>
                            {l.status}
                          </td>
                          <td className="py-3 text-right">
                            <button
                              onClick={async () => {
                                const res = await apiFetch<any>(`/api/portal/licenses/${l.id}/offline-token`, { method: 'POST' });
                                copyText(`off-${l.id}`, res.offlineEntitlementToken);
                                setBannerSuccess(`24h signed offline token generated & copied (expires ${res.expiresAt}).`);
                              }}
                              className="px-2.5 py-1 text-xs font-sans font-medium border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                            >
                              Mint 24h Token
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <form
                onSubmit={handleCreateKey}
                className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-4"
              >
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">Issue / Replace Single Active API Credential</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Strict 1-Key Policy: Your account keeps one active API credential bound to <strong>{activeBoundApp?.name || 'your bound app'}</strong>. Issuing a new key automatically revokes any previous active key.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input
                    required
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                    placeholder="Key Label (e.g. Production Gateway Key)"
                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                  <select
                    value={newKeyEnv}
                    onChange={(e) => setNewKeyEnv(e.target.value as any)}
                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                  >
                    <option value="development">Development (Sandbox)</option>
                    <option value="production">Production (Live Paid Plan Required)</option>
                  </select>
                  <button
                    disabled={!activeBoundApp}
                    className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {activeKey ? 'Issue & Replace Active Key' : 'Generate Active Key'}
                  </button>
                </div>
              </form>

              <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 px-4">Label</th>
                      <th className="py-3 px-4">Bound App</th>
                      <th className="py-3 px-4">Environment</th>
                      <th className="py-3 px-4">Masked Prefix</th>
                      <th className="py-3 px-4">Created / Last Used</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {apiKeys.map((k) => (
                      <tr key={k.id}>
                        <td className="py-3 px-4 font-medium text-slate-900">
                          {renamingKeyId === k.id ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                value={renameKeyValue}
                                onChange={(e) => setRenameKeyValue(e.target.value)}
                                className="px-2 py-1 text-xs bg-white border border-blue-500 rounded focus:outline-none"
                              />
                              <button onClick={() => handleRenameKey(k.id)} className="px-2 py-1 bg-blue-600 text-white rounded text-xs">Save</button>
                              <button onClick={() => setRenamingKeyId(null)} className="px-1.5 py-1 text-slate-500">Cancel</button>
                            </div>
                          ) : (
                            k.name
                          )}
                        </td>
                        <td className="py-3 px-4">{k.appName}</td>
                        <td className="py-3 px-4 capitalize font-mono">{k.environment}</td>
                        <td className="py-3 px-4 font-mono">{k.keyPrefix}...</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                          <div>{new Date(k.createdAt).toLocaleDateString()}</div>
                          <div className="text-[11px]">
                            {k.lastUsedAt ? `Used ${new Date(k.lastUsedAt).toLocaleString()}` : 'Never used'}
                          </div>
                        </td>
                        <td className={`py-3 px-4 uppercase font-medium ${k.status === 'active' ? 'text-emerald-600' : 'text-red-600'}`}>
                          {k.status}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-2.5">
                            <button
                              onClick={() => {
                                setRenamingKeyId(k.id);
                                setRenameKeyValue(k.name);
                              }}
                              className="inline-flex items-center gap-1 text-slate-600 hover:text-blue-600"
                            >
                              <Pencil className="w-3 h-3" /> Rename
                            </button>
                            {k.status === 'active' && (
                              <>
                                <button onClick={() => handleRotateKey(k)} className="inline-flex items-center gap-1 text-blue-600 hover:underline">
                                  <RefreshCw className="w-3 h-3" /> Rotate
                                </button>
                                <button
                                  onClick={async () => {
                                    await apiFetch(`/api/portal/api-keys/${k.id}`, { method: 'DELETE' });
                                    setBannerSuccess('API key revoked.');
                                    await loadWorkspaceData();
                                  }}
                                  className="text-red-600 hover:underline"
                                >
                                  Revoke
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'tester' && (
            <TestingLab apps={apps} licenses={licenses} />
          )}

          {tab === 'verifications' && (
            <div className="space-y-6">
              {/* Verification History Table */}
              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">Verification & Enrollment History ({verifTotal})</h2>
                    <p className="text-xs text-slate-500">
                      Review biometric attempts or submit formal erasure requests to INCORRUPT PRIVATE LIMITED.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <input
                      value={verifSearch}
                      onChange={(e) => {
                        setVerifPage(1);
                        setVerifSearch(e.target.value);
                      }}
                      placeholder="Search User ID, Request ID, Error..."
                      className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                    <select
                      value={verifStatusFilter}
                      onChange={(e) => {
                        setVerifPage(1);
                        setVerifStatusFilter(e.target.value);
                      }}
                      className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    >
                      <option value="all">All Statuses</option>
                      <option value="passed">Passed</option>
                      <option value="failed">Failed</option>
                      <option value="blocked">Blocked</option>
                    </select>
                    <select
                      value={verifTypeFilter}
                      onChange={(e) => {
                        setVerifPage(1);
                        setVerifTypeFilter(e.target.value);
                      }}
                      className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    >
                      <option value="all">All Types</option>
                      <option value="enroll">Enroll</option>
                      <option value="verify">Verify</option>
                      <option value="login">Login</option>
                    </select>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2.5 pr-4">Request ID / User</th>
                        <th className="py-2.5 pr-4">Type · Platform</th>
                        <th className="py-2.5 pr-4">Score · Liveness</th>
                        <th className="py-2.5 pr-4">GPS</th>
                        <th className="py-2.5 pr-4">Outcome</th>
                        <th className="py-2.5 pr-4">Timestamp</th>
                        <th className="py-2.5 text-right">Deletion</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {verifications.map((v) => (
                        <tr key={v.id}>
                          <td className="py-2.5 pr-4">
                            <div className="font-semibold text-slate-900">{v.externalUserId}</div>
                            <div className="text-[11px] text-slate-500">{v.requestId || `#${v.id}`} · {v.appName}</div>
                          </td>
                          <td className="py-2.5 pr-4 capitalize">
                            {v.sessionType} · {v.platform}
                          </td>
                          <td className="py-2.5 pr-4">
                            {v.similarityScore !== null ? `${(v.similarityScore * 100).toFixed(1)}%` : '—'} ·{' '}
                            {v.livenessPassed ? 'Live' : 'Failed'}
                          </td>
                          <td className="py-2.5 pr-4">{v.gpsStatus || (v.gpsPassed ? 'captured' : 'blocked')}</td>
                          <td className="py-2.5 pr-4">
                            <span className={`font-semibold uppercase ${v.status === 'passed' ? 'text-emerald-600' : 'text-red-600'}`}>
                              {v.status}
                            </span>
                            {v.errorCode && <div className="text-[11px] text-slate-500">{v.errorCode}</div>}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-500">
                            <div>{new Date(v.createdAt).toLocaleString()}</div>
                            {v.durationMs > 0 && <div className="text-[11px]">{v.durationMs}ms</div>}
                          </td>
                          <td className="py-2.5 text-right font-sans">
                            {v.deletionRequest ? (
                              <span className="font-mono text-[11px] text-amber-600">
                                {v.deletionRequest.requestCode} ({v.deletionRequest.status})
                              </span>
                            ) : (
                              <button
                                onClick={() => {
                                  setDeleteTargetSession(v);
                                  setDelReasonCode('incorrect_verification');
                                  setDelExplanation('');
                                  setDelConfirmed(false);
                                }}
                                className="text-red-600 hover:underline font-medium whitespace-nowrap"
                              >
                                Request Deletion
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {verifTotal > 20 && (
                  <div className="flex items-center justify-between pt-2 text-xs text-slate-500">
                    <span className="font-mono">Page {verifPage} of {Math.ceil(verifTotal / 20)}</span>
                    <div className="flex gap-2">
                      <button
                        disabled={verifPage <= 1}
                        onClick={() => setVerifPage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1 border border-slate-300 rounded-lg disabled:opacity-40"
                      >
                        Previous
                      </button>
                      <button
                        disabled={verifPage * 20 >= verifTotal}
                        onClick={() => setVerifPage((p) => p + 1)}
                        className="px-3 py-1 border border-slate-300 rounded-lg disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Submitted Deletion Requests Tracker */}
              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6">
                <div className="flex items-center gap-2 mb-4">
                  <FileWarning className="w-4 h-4 text-amber-600" />
                  <h3 className="text-base font-semibold text-slate-900">Biometric Deletion Request Tracker</h3>
                </div>
                {deletionRequests.length === 0 ? (
                  <p className="text-xs text-slate-500">No verification or biometric deletion requests submitted.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-4">Request Code</th>
                          <th className="py-2 pr-4">User ID</th>
                          <th className="py-2 pr-4">Reason</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 pr-4">Owner Response / Notes</th>
                          <th className="py-2">Submitted</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {deletionRequests.map((dr) => (
                          <tr key={dr.id}>
                            <td className="py-2.5 pr-4 font-mono font-semibold">{dr.requestCode}</td>
                            <td className="py-2.5 pr-4 font-mono">{dr.externalUserId}</td>
                            <td className="py-2.5 pr-4">{dr.reasonCode}</td>
                            <td className={`py-2.5 pr-4 font-mono uppercase font-semibold ${
                              dr.status === 'completed' || dr.status === 'approved'
                                ? 'text-emerald-600'
                                : dr.status === 'rejected'
                                  ? 'text-red-600'
                                  : 'text-amber-600'
                            }`}>
                              {dr.status}
                            </td>
                            <td className="py-2.5 pr-4 text-slate-500">
                              {dr.rejectionReason ? `Rejected: ${dr.rejectionReason}` : dr.adminResponse || '—'}
                            </td>
                            <td className="py-2.5 font-mono text-slate-500">{new Date(dr.createdAt).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Duplicate Face Alerts (Cross-Client Masked) */}
              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6">
                <h3 className="text-base font-semibold mb-1 text-slate-900">1:N Duplicate Face Alerts</h3>
                <p className="text-xs text-slate-500 mb-4">
                  Same-client alerts display your matched External User ID. Cross-client conflicts mask external tenant identities for strict privacy isolation.
                </p>
                {duplicateAlerts.length === 0 ? (
                  <p className="text-xs text-slate-500">No duplicate face collisions detected.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs font-mono tabular-nums">
                      <thead className="border-b border-slate-200 text-slate-500 font-sans">
                        <tr>
                          <th className="py-2 pr-4">Attempted User</th>
                          <th className="py-2 pr-4">Matched Identity</th>
                          <th className="py-2 pr-4">Scope</th>
                          <th className="py-2 pr-4">Similarity</th>
                          <th className="py-2 pr-4">Action</th>
                          <th className="py-2">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {duplicateAlerts.map((da) => (
                          <tr key={da.id}>
                            <td className="py-2 pr-4">{da.attemptedExternalUserId}</td>
                            <td className="py-2 pr-4">{da.matchedExternalUserId}</td>
                            <td className="py-2 pr-4 uppercase">{da.scope}</td>
                            <td className="py-2 pr-4">{(da.similarityScore * 100).toFixed(1)}%</td>
                            <td className="py-2 pr-4 text-amber-600">{da.actionTaken}</td>
                            <td className="py-2 text-slate-500">{new Date(da.createdAt).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'billing' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-3">
                <h2 className="text-base font-semibold text-slate-900">Current Subscription & Entitlements</h2>
                <div className="flex flex-wrap items-center justify-between gap-4 text-sm">
                  <div>
                    <div className="font-semibold text-lg text-slate-900">{activeSub?.plan?.name || 'Developer Sandbox'}</div>
                    <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                      Cycle: {activeSub?.plan?.billingCycle || 'free'} · Status: {activeSub?.status || 'active'} ·{' '}
                      {activeSub?.customPriceCents !== null && activeSub?.customPriceCents !== undefined
                        ? `Custom Price: $${(activeSub.customPriceCents / 100).toFixed(2)} · `
                        : ''}
                      {activeSub?.expiresAt
                        ? `Expires ${new Date(activeSub.expiresAt).toLocaleDateString()}`
                        : 'No expiration'}
                    </div>
                  </div>
                  {primaryLicense && (
                    <div className="text-xs font-mono tabular-nums text-slate-600">
                      {(primaryLicense.apiLimitMonthly || 0).toLocaleString()} API · {(primaryLicense.authLimitMonthly || 0).toLocaleString()} Verif · {(primaryLicense.enrollmentLimitMonthly || 0).toLocaleString()} Enroll · {primaryLicense.deviceLimit} Devices · {primaryLicense.gpsAccess ? 'GPS' : 'No GPS'} · {primaryLicense.livenessAccess ? 'Liveness' : 'No Liveness'}
                    </div>
                  )}
                </div>
                {activeSub?.pendingPlanId && (
                  <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900">
                    Scheduled change at next renewal ({activeSub.pendingChangeEffectiveAt ? new Date(activeSub.pendingChangeEffectiveAt).toLocaleDateString() : 'upcoming renewal'}): transition to Plan #{activeSub.pendingPlanId}.
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleSubmitPayment}
                  className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-4"
                >
                  <h2 className="text-base font-semibold text-slate-900">Manual Subscription Checkout & Verification</h2>
                  <p className="text-xs text-slate-500">
                    Paid subscriptions and production keys activate strictly after independent payment verification by INCORRUPT PRIVATE LIMITED.
                  </p>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Subscription Plan
                      </label>
                      <select
                        value={checkoutPlanId}
                        onChange={(e) => setCheckoutPlanId(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      >
                        {plans
                          .filter((p) => p.priceCents > 0)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} — ${(p.priceCents / 100).toFixed(2)} ({p.billingCycle})
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Payment Method
                      </label>
                      <select
                        value={checkoutMethodId}
                        onChange={(e) => setCheckoutMethodId(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      >
                        {paymentMethods.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {selectedMethod && (
                    <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                      <div className="font-semibold text-slate-900">
                        Transfer Details ({selectedMethod.currency})
                      </div>
                      <div className="font-mono text-sm select-all text-blue-700">
                        {selectedMethod.accountIdentifier}
                      </div>
                      <p className="text-slate-600">{selectedMethod.instructions}</p>
                      {selectedMethod.qrImageUrl && (
                        <img
                          src={selectedMethod.qrImageUrl}
                          alt="Payment QR"
                          referrerPolicy="no-referrer"
                          className="w-40 h-40 object-contain rounded border border-slate-200 bg-white p-1"
                        />
                      )}
                      {selectedPlan && (
                        <div className="font-mono font-semibold pt-1 text-slate-900">
                          Exact Amount Due: ${(selectedPlan.priceCents / 100).toFixed(2)} {selectedPlan.currency}
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Transaction ID / UTR / TxHash
                    </label>
                    <input
                      required
                      value={txRef}
                      onChange={(e) => setTxRef(e.target.value)}
                      placeholder="Unique payment reference ID"
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Upload Payment Receipt Screenshot (PNG/JPG)
                    </label>
                    <input
                      type="file"
                      accept="image/*"
                      required
                      onChange={handleScreenshotUpload}
                      className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-900 file:text-white file:text-xs"
                    />
                  </div>

                  <button className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 whitespace-nowrap shrink-0">
                    Submit Payment Proof for Verification
                  </button>
                </form>

                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl shadow-xs p-6">
                  <h2 className="text-base font-semibold mb-4 text-slate-900">Payment History</h2>
                  {payments.length === 0 ? (
                    <p className="text-xs text-slate-500">No payment requests submitted yet.</p>
                  ) : (
                    <div className="space-y-3">
                      {payments.map((p) => (
                        <div key={p.id} className="pb-3 border-b border-slate-100 text-xs">
                          <div className="flex items-center justify-between font-medium text-slate-900">
                            <span>{p.planName}</span>
                            <span className="font-mono tabular-nums">${(p.amountCents / 100).toFixed(2)}</span>
                          </div>
                          <div className="text-slate-500 font-mono mt-0.5">
                            Ref: {p.transactionRef} · {p.methodLabel}
                          </div>
                          <div className="mt-1 flex items-center justify-between">
                            <span
                              className={`font-semibold uppercase ${
                                p.status === 'approved'
                                  ? 'text-emerald-600'
                                  : p.status === 'rejected'
                                    ? 'text-red-600'
                                    : 'text-amber-600'
                              }`}
                            >
                              {p.status}
                            </span>
                            <span className="text-slate-400">{new Date(p.createdAt).toLocaleDateString()}</span>
                          </div>
                          {p.rejectionReason && (
                            <p className="mt-1 text-red-600">Reason: {p.rejectionReason}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'logs' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6">
                <div className="flex items-center gap-2 mb-4">
                  <Smartphone className="w-4 h-4 text-blue-600" />
                  <h2 className="text-base font-semibold text-slate-900">Registered Devices</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2.5 pr-4">Device</th>
                        <th className="py-2.5 pr-4">Platform</th>
                        <th className="py-2.5 pr-4">App</th>
                        <th className="py-2.5 pr-4">Last Seen</th>
                        <th className="py-2.5 text-right">Access</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {devices.map((d) => (
                        <tr key={d.id}>
                          <td className="py-2.5 pr-4 font-mono">{d.deviceName}</td>
                          <td className="py-2.5 pr-4 capitalize">{d.platform}</td>
                          <td className="py-2.5 pr-4">{d.appName}</td>
                          <td className="py-2.5 pr-4 font-mono">{new Date(d.lastSeenAt).toLocaleString()}</td>
                          <td className="py-2.5 text-right">
                            <button
                              onClick={async () => {
                                await apiFetch(`/api/portal/devices/${d.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ isBlocked: !d.isBlocked }),
                                });
                                await loadWorkspaceData();
                              }}
                              className={`text-xs font-medium ${d.isBlocked ? 'text-emerald-600' : 'text-red-600'} hover:underline`}
                            >
                              {d.isBlocked ? 'Unblock Device' : 'Block Device'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6">
                <h2 className="text-base font-semibold mb-4 text-slate-900">Workspace Security Events</h2>
                {securityEvents.length === 0 ? (
                  <p className="text-xs text-slate-500">No security alerts recorded for this workspace.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-4">Timestamp</th>
                          <th className="py-2 pr-4">Event</th>
                          <th className="py-2 pr-4">Severity</th>
                          <th className="py-2 pr-4">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {securityEvents.map((ev) => (
                          <tr key={ev.id}>
                            <td className="py-2 pr-4 font-mono text-slate-500">{new Date(ev.createdAt).toLocaleString()}</td>
                            <td className="py-2 pr-4 font-mono font-semibold">{ev.eventType}</td>
                            <td className={`py-2 pr-4 font-mono uppercase ${
                              ev.severity === 'high' || ev.severity === 'critical' ? 'text-red-600' : 'text-amber-600'
                            }`}>{ev.severity}</td>
                            <td className="py-2 pr-4 text-slate-600">{ev.description}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'privacy' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 flex flex-wrap items-end gap-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Biometric Retention Policy</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Enrolled embeddings are AES-256-GCM encrypted and never store raw facial images.
                  </p>
                </div>
                <div className="flex items-center gap-2 ml-auto">
                  <input
                    type="number"
                    min="1"
                    max="3650"
                    value={retentionDays}
                    onChange={(e) => setRetentionDays(e.target.value)}
                    className="w-24 px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                  <span className="text-xs text-slate-500">days</span>
                  <button
                    onClick={async () => {
                      await apiFetch('/api/portal/company', {
                        method: 'PATCH',
                        body: JSON.stringify({ retentionDays: Number(retentionDays) }),
                      });
                      await refreshProfile();
                      setBannerSuccess('Biometric retention policy updated.');
                    }}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg whitespace-nowrap shrink-0"
                  >
                    Save Policy
                  </button>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6">
                <h2 className="text-base font-semibold mb-4 text-slate-900">Enrolled Biometric Templates</h2>
                {templates.length === 0 ? (
                  <p className="text-xs text-slate-500">No encrypted face templates enrolled yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2.5 pr-4">External User ID</th>
                          <th className="py-2.5 pr-4">App</th>
                          <th className="py-2.5 pr-4">Quality</th>
                          <th className="py-2.5 pr-4">Consent Granted</th>
                          <th className="py-2.5 pr-4">Retention Expires</th>
                          <th className="py-2.5 text-right">Erasure</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {templates.map((t) => (
                          <tr key={t.id}>
                            <td className="py-2.5 pr-4">{t.externalUserId}</td>
                            <td className="py-2.5 pr-4 font-sans">{t.appName}</td>
                            <td className="py-2.5 pr-4">{t.qualityScore}</td>
                            <td className="py-2.5 pr-4">{new Date(t.consentGrantedAt).toLocaleDateString()}</td>
                            <td className="py-2.5 pr-4">{t.expiresAt ? new Date(t.expiresAt).toLocaleDateString() : '—'}</td>
                            <td className="py-2.5 text-right">
                              <button
                                onClick={async () => {
                                  await apiFetch(`/api/portal/biometrics/${t.id}`, { method: 'DELETE' });
                                  await loadWorkspaceData();
                                }}
                                className="inline-flex items-center gap-1 text-red-600 hover:underline font-sans whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete Template
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'docs' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6">
                <h2 className="text-base font-semibold mb-4 text-slate-900">SDK Packages (ZIP Downloads)</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  {sdkVersions.map((s) => (
                    <a
                      key={s.id}
                      href={`/api/sdk-download/${s.platform}`}
                      className="p-4 rounded-lg border border-slate-200 hover:border-blue-500 transition-colors flex flex-col justify-between bg-white"
                    >
                      <div>
                        <div className="font-semibold text-sm capitalize text-slate-900">{s.platform.replace('-', ' ')}</div>
                        <div className="text-xs font-mono text-slate-500 mt-0.5">v{s.version}</div>
                      </div>
                      <span className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-600">
                        <Download className="w-3.5 h-3.5" /> Download ZIP
                      </span>
                    </a>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                {docs.map((d) => (
                  <div key={d.id} className="bg-white border border-slate-200 rounded-xl shadow-xs p-6">
                    <div className="text-xs text-slate-500">
                      {d.category} · {d.sdkPlatform} · v{d.sdkVersion}
                    </div>
                    <h3 className="text-base font-bold mt-1 text-slate-900">{d.title}</h3>
                    <p className="text-xs text-slate-600 mt-1">{d.summary}</p>
                    <div className="mt-3 text-xs whitespace-pre-wrap text-slate-700 leading-relaxed">
                      {d.contentMarkdown}
                    </div>
                    {d.codeExample && (
                      <pre className="mt-3 p-3 rounded-lg bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto">
                        {d.codeExample}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'support' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-6">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await apiFetch('/api/portal/tickets', {
                      method: 'POST',
                      body: JSON.stringify({ subject: ticketSubject, message: ticketMsg }),
                    });
                    setTicketSubject('');
                    setTicketMsg('');
                    setBannerSuccess('Support ticket opened.');
                    await loadWorkspaceData();
                  }}
                  className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-3"
                >
                  <h2 className="text-base font-semibold text-slate-900">Open Support Ticket</h2>
                  <input
                    required
                    value={ticketSubject}
                    onChange={(e) => setTicketSubject(e.target.value)}
                    placeholder="Ticket Subject"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                  <textarea
                    required
                    rows={3}
                    value={ticketMsg}
                    onChange={(e) => setTicketMsg(e.target.value)}
                    placeholder="Describe your SDK, transfer, or billing question..."
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                  <button className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg whitespace-nowrap shrink-0">
                    Submit Ticket
                  </button>
                </form>

                <div className="space-y-3">
                  {tickets.map((t) => (
                    <div key={t.id} className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-slate-900">{t.subject}</h3>
                        <span className="text-xs font-mono uppercase text-blue-600">{t.status}</span>
                      </div>
                      <div className="mt-3 space-y-2 text-xs">
                        {t.messages?.map((m: any) => (
                          <div key={m.id} className="p-2.5 rounded bg-slate-50 border border-slate-200">
                            <span className="font-semibold capitalize text-slate-900">{m.senderRole.replace('_', ' ')}: </span>
                            <span className="text-slate-700">{m.message}</span>
                          </div>
                        ))}
                      </div>
                      <div className="mt-3 flex gap-2">
                        <input
                          value={ticketReply[t.id] || ''}
                          onChange={(e) => setTicketReply((prev) => ({ ...prev, [t.id]: e.target.value }))}
                          placeholder="Write reply..."
                          className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                        />
                        <button
                          onClick={async () => {
                            await apiFetch(`/api/portal/tickets/${t.id}/reply`, {
                              method: 'POST',
                              body: JSON.stringify({ message: ticketReply[t.id] }),
                            });
                            setTicketReply((prev) => ({ ...prev, [t.id]: '' }));
                            await loadWorkspaceData();
                          }}
                          className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg whitespace-nowrap shrink-0"
                        >
                          Send
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-5 space-y-6">
                <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-blue-600" />
                    <h2 className="text-base font-semibold text-slate-900">Two-Factor Authentication (TOTP)</h2>
                  </div>
                  <p className="text-xs text-slate-500">
                    Status: <span className="font-semibold text-slate-900">{profile?.totpEnabled ? 'Enabled' : 'Disabled'}</span>
                  </p>
                  {!profile?.totpEnabled ? (
                    <>
                      <button
                        onClick={async () => {
                          const res = await apiFetch<any>('/api/auth/2fa/setup', { method: 'POST' });
                          setTotpQr(res.qrDataUrl);
                          setTotpSecret(res.manualSecret);
                        }}
                        className="px-3 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg whitespace-nowrap shrink-0"
                      >
                        Generate Authenticator QR
                      </button>
                      {totpQr && (
                        <div className="space-y-3 pt-2">
                          <img src={totpQr} alt="TOTP QR" className="w-40 h-40 rounded border border-slate-200 bg-white p-1" />
                          <div className="text-xs font-mono text-slate-500 break-all">Secret: {totpSecret}</div>
                          <div className="flex gap-2">
                            <input
                              value={totpCode}
                              onChange={(e) => setTotpCode(e.target.value)}
                              placeholder="6-digit code"
                              className="px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-600"
                            />
                            <button
                              onClick={async () => {
                                await apiFetch('/api/auth/2fa/verify', {
                                  method: 'POST',
                                  body: JSON.stringify({ code: totpCode }),
                                });
                                setTotpQr('');
                                setTotpCode('');
                                await refreshProfile();
                                setBannerSuccess('TOTP Two-Factor Authentication enabled.');
                              }}
                              className="px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded-lg whitespace-nowrap shrink-0"
                            >
                              Verify & Enable
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <button
                      onClick={async () => {
                        await apiFetch('/api/auth/2fa/disable', { method: 'POST' });
                        await refreshProfile();
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-red-600 border border-red-300 rounded-lg whitespace-nowrap shrink-0"
                    >
                      Disable 2FA
                    </button>
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold text-slate-900">Notifications</h2>
                    <button
                      onClick={async () => {
                        await apiFetch('/api/portal/notifications/read-all', { method: 'POST' });
                        await loadWorkspaceData();
                      }}
                      className="text-xs text-blue-600 hover:underline whitespace-nowrap shrink-0"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {notifications.map((n) => (
                      <div key={n.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                        <div className="font-semibold text-slate-900">{n.title}</div>
                        <div className="text-slate-600 mt-0.5">{n.message}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
