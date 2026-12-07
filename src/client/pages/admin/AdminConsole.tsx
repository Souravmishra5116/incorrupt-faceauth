import React, { useEffect, useState, useCallback } from 'react';
import {
  LayoutDashboard,
  Building2,
  Layers,
  Receipt,
  Wallet,
  KeyRound,
  BookOpen,
  LifeBuoy,
  FileSearch,
  LogOut,
  Menu,
  Check,
  X,
  Eye,
  ShieldCheck,
  SlidersHorizontal,
  ArrowLeftRight,
  ScanFace,
  FileWarning,
  ShieldAlert,
  Download,
  Settings,
  Inbox,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ClientManagementModule } from './ClientManagementModule';
import { PlanManagementModule } from './PlanManagementModule';
import { DemoVerificationModule } from './DemoVerificationModule';
import {
  CompanyProfileSettingsPanel,
  WebsiteEnquiriesPanel,
} from './BusinessAndEnquiriesModule';

type AdminTab =
  | 'overview'
  | 'companies'
  | 'transfers'
  | 'verifications'
  | 'demo-verifications'
  | 'deletions'
  | 'plans'
  | 'payments'
  | 'methods'
  | 'licenses'
  | 'keys'
  | 'labconfig'
  | 'security'
  | 'company-profile'
  | 'enquiries'
  | 'docs'
  | 'tickets'
  | 'audit';

export function AdminConsole({
  onViewLanding,
}: {
  onViewLanding: () => void;
}) {
  const { profile, firebaseUser, signOut, apiFetch } = useAuth();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [stats, setStats] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [applications, setApplications] = useState<any[]>([]);
  const [transfers, setTransfers] = useState<any[]>([]);
  const [transferSearch, setTransferSearch] = useState('');
  const [transferStatusFilter, setTransferStatusFilter] = useState('all');
  const [verifications, setVerifications] = useState<any[]>([]);
  const [verifFilter, setVerifFilter] = useState('all');
  const [verifSearch, setVerifSearch] = useState('');
  const [duplicateAlerts, setDuplicateAlerts] = useState<any[]>([]);
  const [deletionRequests, setDeletionRequests] = useState<any[]>([]);
  const [devices, setDevices] = useState<any[]>([]);
  const [securityEvents, setSecurityEvents] = useState<any[]>([]);
  const [adminUsers, setAdminUsers] = useState<any[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [planHistory, setPlanHistory] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [paymentFilter, setPaymentFilter] = useState<string>('pending');
  const [methods, setMethods] = useState<any[]>([]);
  const [licenses, setLicenses] = useState<any[]>([]);
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [sdkVersions, setSdkVersions] = useState<any[]>([]);
  const [labConfig, setLabConfig] = useState<any>({
    defaultVoiceLanguage: 'en',
    voiceEnabledByDefault: true,
    defaultChallenges: ['look_straight', 'turn_left', 'turn_right', 'blink', 'return_center'],
    defaultMatchThreshold: 0.78,
    duplicateSimilarityThreshold: 0.88,
    crossClientDuplicateThreshold: 0.9,
    gpsDefaultEnabled: true,
    gpsDefaultRequired: false,
    gpsDefaultRadiusM: 500,
    gpsAccuracyThresholdM: 300,
    maxChallengeRetries: 2,
    challengeTimeoutMs: 12000,
    transfersEnabled: true,
    transferCooldownHours: 24,
    maxTransferCount: 5,
    transferManualApproval: false,
  });
  const [docs, setDocs] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  // Modal / Drawer states
  const [reviewPayment, setReviewPayment] = useState<any>(null);
  const [adminNotes, setAdminNotes] = useState('');
  const [rejectReason, setRejectReason] = useState('');

  const [reviewDeletion, setReviewDeletion] = useState<any>(null);
  const [delAdminNotes, setDelAdminNotes] = useState('');
  const [delRejectReason, setDelRejectReason] = useState('');
  const [delEraseTemplates, setDelEraseTemplates] = useState(true);

  const [transferRejectTarget, setTransferRejectTarget] = useState<any>(null);
  const [transferRejectReason, setTransferRejectReason] = useState('');

  // Doc builder form
  const [docTitle, setDocTitle] = useState('');
  const [docCat, setDocCat] = useState('Guides');
  const [docPlatform, setDocPlatform] = useState('all');
  const [docContent, setDocContent] = useState('');
  const [docCode, setDocCode] = useState('');

  // Support reply
  const [replyText, setReplyText] = useState<Record<number, string>>({});

  const loadAdminData = useCallback(async () => {
    setErrorMsg('');
    try {
      const txQs = new URLSearchParams({
        status: transferStatusFilter,
        search: transferSearch,
      });
      const verQs = new URLSearchParams({
        status: verifFilter,
        search: verifSearch,
      });

      const [
        sRes,
        anaRes,
        appRes,
        txRes,
        verRes,
        dupRes,
        delRes,
        devRes,
        secRes,
        usrRes,
        pRes,
        payRes,
        mRes,
        lRes,
        kRes,
        cfgRes,
        sdkRes,
        dRes,
        tRes,
        aRes,
      ] = await Promise.all([
        apiFetch<any>('/api/admin/stats'),
        apiFetch<any>('/api/admin/analytics'),
        apiFetch<any>('/api/admin/applications'),
        apiFetch<any>(`/api/admin/transfers?${txQs.toString()}`),
        apiFetch<any>(`/api/admin/verifications?${verQs.toString()}`),
        apiFetch<any>('/api/admin/duplicate-alerts'),
        apiFetch<any>('/api/admin/deletion-requests'),
        apiFetch<any>('/api/admin/devices'),
        apiFetch<any>('/api/admin/security-events'),
        apiFetch<any>('/api/admin/admin-users'),
        apiFetch<any>('/api/admin/plans'),
        apiFetch<any>('/api/admin/payments'),
        apiFetch<any>('/api/admin/payment-methods'),
        apiFetch<any>('/api/admin/licenses'),
        apiFetch<any>('/api/admin/api-keys'),
        apiFetch<any>('/api/admin/settings'),
        apiFetch<any>('/api/admin/sdk-versions'),
        apiFetch<any>('/api/admin/docs'),
        apiFetch<any>('/api/admin/tickets'),
        apiFetch<any>('/api/admin/audit-logs'),
      ]);

      setStats(sRes.stats);
      setAnalytics(anaRes);
      setApplications(appRes.applications || []);
      setTransfers(txRes.transfers || []);
      setVerifications(verRes.verifications || []);
      setDuplicateAlerts(dupRes.alerts || []);
      setDeletionRequests(delRes.requests || []);
      setDevices(devRes.devices || []);
      setSecurityEvents(secRes.events || []);
      setAdminUsers(usrRes.users || []);
      setPlans(pRes.plans || []);
      setPlanHistory(pRes.planHistory || []);
      setPayments(payRes.payments || []);
      setMethods(mRes.paymentMethods || []);
      setLicenses(lRes.licenses || []);
      setApiKeys(kRes.apiKeys || []);
      if (cfgRes.config) setLabConfig(cfgRes.config);
      setSdkVersions(sdkRes.sdkVersions || []);
      setDocs(dRes.docs || []);
      setTickets(tRes.tickets || []);
      setAuditLogs(aRes.auditLogs || []);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load Owner console');
    }
  }, [apiFetch, transferSearch, transferStatusFilter, verifFilter, verifSearch]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleMethodQrUpload = async (methodId: number, file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        await apiFetch(`/api/admin/payment-methods/${methodId}`, {
          method: 'PATCH',
          body: JSON.stringify({ qrImageUrl: reader.result }),
        });
        setSuccessMsg('Payment QR image updated.');
        await loadAdminData();
      }
    };
    reader.readAsDataURL(file);
  };

  const handleExportTransfers = async (format: 'csv' | 'json') => {
    setErrorMsg('');
    try {
      const token = firebaseUser ? await firebaseUser.getIdToken() : '';
      const res = await fetch(`/api/admin/transfers/export?format=${format}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `incorrupt-sdk-transfers.${format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export transfers');
    }
  };

  const saveSettings = async (patch: Record<string, unknown>, msg: string) => {
    await apiFetch('/api/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    setSuccessMsg(msg);
    await loadAdminData();
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Owner Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'companies', label: 'Client & Company Mgmt', icon: <Building2 className="w-4 h-4" /> },
    { id: 'plans', label: 'Subscription Plans', icon: <Layers className="w-4 h-4" /> },
    { id: 'payments', label: 'Manual Payments', icon: <Receipt className="w-4 h-4" /> },
    { id: 'methods', label: 'Payment Methods', icon: <Wallet className="w-4 h-4" /> },
    { id: 'licenses', label: 'Licenses', icon: <KeyRound className="w-4 h-4" /> },
    { id: 'keys', label: 'API Keys Oversight', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'transfers', label: 'Apps & Transfers', icon: <ArrowLeftRight className="w-4 h-4" /> },
    { id: 'verifications', label: 'Verifications & Duplicates', icon: <ScanFace className="w-4 h-4" /> },
    {
      id: 'demo-verifications',
      label: stats?.demoStats?.activeDemoRecords
        ? `Demo Verification Mgmt (${stats.demoStats.activeDemoRecords})`
        : 'Demo Verification Mgmt',
      icon: <ShieldCheck className="w-4 h-4" />,
    },
    { id: 'deletions', label: 'Deletion Requests', icon: <FileWarning className="w-4 h-4" /> },
    { id: 'company-profile', label: 'Company Profile & Contact', icon: <Settings className="w-4 h-4" /> },
    {
      id: 'enquiries',
      label: stats?.newEnquiries ? `Website Enquiries (${stats.newEnquiries})` : 'Website Enquiries',
      icon: <Inbox className="w-4 h-4" />,
    },
    { id: 'labconfig', label: 'Thresholds & SDKs', icon: <SlidersHorizontal className="w-4 h-4" /> },
    { id: 'security', label: 'Security & Admins', icon: <ShieldAlert className="w-4 h-4" /> },
    { id: 'docs', label: 'Docs Manager', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'tickets', label: 'Support Desk', icon: <LifeBuoy className="w-4 h-4" /> },
    { id: 'audit', label: 'Audit Logs', icon: <FileSearch className="w-4 h-4" /> },
  ];

  const filteredPayments = paymentFilter
    ? payments.filter((p) => p.status === paymentFilter)
    : payments;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 shrink-0 bg-white border-r border-slate-200 flex flex-col justify-between p-4 transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="overflow-y-auto pr-1">
          <div className="px-2 pb-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <button onClick={onViewLanding} className="text-base font-bold tracking-tight text-left text-slate-900">
                INCORRUPT Owner
              </button>
              <div className="text-[11px] font-semibold text-blue-600 mt-0.5">
                INCORRUPT PRIVATE LIMITED
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 lg:hidden"
              aria-label="Close navigation"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="mt-4 space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  setTab(item.id);
                  setMobileNavOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  tab === item.id
                    ? 'bg-blue-50 text-blue-700 border border-blue-200/80'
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
          <button
            onClick={onViewLanding}
            className="w-full py-2 px-3 text-xs font-medium border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            View Public Website
          </button>
          <div className="flex items-center justify-between px-2 py-1 text-xs text-slate-500">
            <span className="truncate">{profile?.email}</span>
            <button onClick={signOut} title="Sign Out" className="hover:text-red-600 shrink-0 ml-2">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 lg:hidden shrink-0"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs text-slate-500 truncate">
              INCORRUPT PRIVATE LIMITED · Owner Console /{' '}
              <span className="font-semibold text-slate-900 capitalize">{tab.replace('-', ' ')}</span>
            </div>
          </div>
          <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap shrink-0 hidden sm:inline">
            Light SaaS Console · RBAC Enforced
          </span>
        </header>

        <main className="p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-6">
          {errorMsg && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center justify-between">
              <span>{errorMsg}</span>
              <button onClick={() => setErrorMsg('')}><X className="w-3.5 h-3.5" /></button>
            </div>
          )}
          {successMsg && (
            <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 flex items-center justify-between">
              <span>{successMsg}</span>
              <button onClick={() => setSuccessMsg('')}><X className="w-3.5 h-3.5" /></button>
            </div>
          )}

          {/* Owner Dashboard + Real DB Totals */}
          {tab === 'overview' && stats && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
                  <div className="text-xs text-slate-500 font-medium">Companies & Clients</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {stats.totalCompanies} · {stats.totalClients ?? stats.totalCompanies} users
                  </div>
                  <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                    {stats.activeClients} active · {stats.suspendedAccounts ?? 0} susp · {stats.blockedAccounts ?? 0} blk ·{' '}
                    {stats.deletedAccounts ?? 0} del
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
                  <div className="text-xs text-slate-500 font-medium">Subscriptions & Licenses</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">{stats.activeSubscriptions} active subs</div>
                  <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                    {stats.expiredSubscriptions} expired subs · {stats.activeLicenses}/{stats.totalLicenses} active lic
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
                  <div className="text-xs text-slate-500 font-medium">Verified Revenue & Payments</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
                    ${(stats.totalRevenueCents / 100).toFixed(2)}
                  </div>
                  <div className="mt-1 text-xs font-mono tabular-nums text-amber-600">
                    {stats.pendingPayments} pending · {stats.approvedPayments} approved
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
                  <div className="text-xs text-slate-500 font-medium">Subscription Plans</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">{stats.totalPlans ?? plans.length} plans</div>
                  <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                    {stats.activePlans ?? 0} active · {stats.inactivePlans ?? 0} inactive · {stats.archivedPlans ?? 0} archived
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
                  <div className="text-xs text-slate-500 font-medium">Website Enquiries</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">{stats.newEnquiries ?? 0} new</div>
                  <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                    {stats.totalEnquiries ?? 0} total website enquiries
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
                  <div className="text-xs text-slate-500 font-medium">Applications & Bound Slots</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">{stats.activeBoundApplications} bound</div>
                  <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                    {stats.totalApplications} total apps · {stats.pendingTransfers} pending transfers
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
                  <div className="text-xs text-slate-500 font-medium">API Requests & Face Auth</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {stats.totalApiRequests.toLocaleString()}
                  </div>
                  <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                    {stats.authSuccessCount} passed · {stats.authFailCount} failed · {stats.totalEnrollments} enrolls
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
                  <div className="text-xs text-slate-500 font-medium">Compliance & Security Queue</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {stats.openDuplicateAlerts} dup · {stats.pendingDeletionRequests} del
                  </div>
                  <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                    {stats.activeDevices} active devices · {stats.totalTransfers} total transfers
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
                  <div className="text-xs text-slate-500 font-medium">Public Live Demo Registry</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {stats.demoStats?.activeDemoRecords ?? 0} verified faces
                  </div>
                  <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                    {stats.demoStats?.blockedRepeatAttempts ?? 0} repeat blocks ·{' '}
                    {stats.demoStats?.totalDemoAttempts ?? 0} attempts
                  </div>
                </div>
              </div>

              {analytics?.byCompany?.length > 0 && (() => {
                const topCompanies = analytics.byCompany.slice(0, 8);
                const maxVal = Math.max(
                  1,
                  ...topCompanies.map((r: any) =>
                    Math.max(Number(r.apiCalls || 0), Number(r.authSuccess || 0) + Number(r.authFail || 0) + Number(r.enrolls || 0))
                  )
                );
                return (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-base font-semibold text-slate-900">Live Biometric Volume by Tenant</h2>
                        <span className="text-[11px] font-mono text-slate-500">Top {topCompanies.length}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-slate-600">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-xs bg-slate-800 inline-block" /> API Calls
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" /> Auth Passed
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" /> Auth Failed
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" /> Enrolls
                        </span>
                      </div>
                      <svg
                        viewBox={`0 0 420 ${Math.max(120, topCompanies.length * 44)}`}
                        className="w-full h-auto"
                        role="img"
                        aria-label="Real-time tenant consumption breakdown chart"
                      >
                        {topCompanies.map((row: any, idx: number) => {
                          const y = idx * 44 + 6;
                          const barMax = 250;
                          const apiW = Math.max(2, (Number(row.apiCalls || 0) / maxVal) * barMax);
                          const passW = (Number(row.authSuccess || 0) / maxVal) * barMax;
                          const failW = (Number(row.authFail || 0) / maxVal) * barMax;
                          const enrollW = (Number(row.enrolls || 0) / maxVal) * barMax;
                          return (
                            <g key={row.companyId} transform={`translate(0, ${y})`}>
                              <text x="0" y="13" fill="#0F172A" fontSize="11" fontWeight="600">
                                {String(row.companyName || '').slice(0, 18)}
                              </text>
                              <text x="416" y="13" textAnchor="end" fill="#64748B" fontSize="10" fontFamily="monospace">
                                {Number(row.apiCalls || 0).toLocaleString()} calls
                              </text>
                              <rect x="135" y="4" width={barMax} height="7" rx="2" fill="#F1F5F9" />
                              <rect x="135" y="4" width={apiW} height="7" rx="2" fill="#1E293B" />
                              <rect x="135" y="15" width={barMax} height="7" rx="2" fill="#F1F5F9" />
                              <rect x="135" y="15" width={passW} height="7" rx="2" fill="#16A34A" />
                              <rect x={135 + passW} y="15" width={failW} height="7" rx="2" fill="#DC2626" />
                              <rect x={135 + passW + failW} y="15" width={enrollW} height="7" rx="2" fill="#2563EB" />
                              <line x1="0" y1="34" x2="420" y2="34" stroke="#E2E8F0" strokeWidth="1" />
                            </g>
                          );
                        })}
                      </svg>
                    </div>

                    <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 shadow-xs">
                      <h2 className="text-base font-semibold text-slate-900 mb-4">Global Client Consumption Breakdown</h2>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs font-mono tabular-nums">
                          <thead className="border-b border-slate-200 text-slate-500 font-sans">
                            <tr>
                              <th className="py-2 pr-4">Company</th>
                              <th className="py-2 pr-4">API Calls</th>
                              <th className="py-2 pr-4">Auth Passed</th>
                              <th className="py-2 pr-4">Auth Failed</th>
                              <th className="py-2">Enrollments</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {analytics.byCompany.map((row: any) => (
                              <tr key={row.companyId} className="hover:bg-slate-50">
                                <td className="py-2.5 pr-4 font-sans font-semibold text-slate-900">{row.companyName}</td>
                                <td className="py-2.5 pr-4">{row.apiCalls.toLocaleString()}</td>
                                <td className="py-2.5 pr-4 text-emerald-600 font-semibold">{row.authSuccess}</td>
                                <td className="py-2.5 pr-4 text-red-600 font-semibold">{row.authFail}</td>
                                <td className="py-2.5 text-blue-600 font-semibold">{row.enrolls}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Complete Client & Company Management */}
          {tab === 'companies' && (
            <ClientManagementModule
              plans={plans}
              apiFetch={apiFetch}
              loadAdminData={loadAdminData}
              setErrorMsg={setErrorMsg}
              setSuccessMsg={setSuccessMsg}
            />
          )}

          {/* Applications & SDK Transfer Governance */}
          {tab === 'transfers' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold">Global SDK Transfer Policy</h2>
                    <p className="text-slate-500">Control global transfer availability, cooldown window, max transfer cap, and manual approval mode.</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleExportTransfers('csv')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" /> Export CSV
                    </button>
                    <button
                      onClick={() => handleExportTransfers('json')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" /> Export JSON
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                  <label className="inline-flex items-center gap-2 py-2">
                    <input
                      type="checkbox"
                      checked={labConfig.transfersEnabled !== false}
                      onChange={(e) => setLabConfig({ ...labConfig, transfersEnabled: e.target.checked })}
                    />
                    SDK Transfers Enabled
                  </label>
                  <label className="inline-flex items-center gap-2 py-2">
                    <input
                      type="checkbox"
                      checked={Boolean(labConfig.transferManualApproval)}
                      onChange={(e) => setLabConfig({ ...labConfig, transferManualApproval: e.target.checked })}
                    />
                    Require Owner Manual Approval
                  </label>
                  <div>
                    <label className="block text-slate-500 mb-1">Cooldown Window (Hours)</label>
                    <input
                      type="number"
                      min="0"
                      value={labConfig.transferCooldownHours ?? 24}
                      onChange={(e) => setLabConfig({ ...labConfig, transferCooldownHours: Number(e.target.value) })}
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Global Max Transfers / License</label>
                    <input
                      type="number"
                      min="0"
                      value={labConfig.maxTransferCount ?? 5}
                      onChange={(e) => setLabConfig({ ...labConfig, maxTransferCount: Number(e.target.value) })}
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
                <button
                  onClick={() => saveSettings(labConfig, 'Transfer governance settings saved.')}
                  className="px-4 py-2 font-semibold bg-blue-600 text-white rounded-lg"
                >
                  Save Transfer Policy
                </button>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-semibold">Transfer Requests & Audit History</h2>
                  <div className="flex gap-2 text-xs">
                    <input
                      value={transferSearch}
                      onChange={(e) => setTransferSearch(e.target.value)}
                      placeholder="Search company, app, identifier..."
                      className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                    <select
                      value={transferStatusFilter}
                      onChange={(e) => setTransferStatusFilter(e.target.value)}
                      className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    >
                      <option value="all">All Statuses</option>
                      <option value="pending_approval">Pending Approval</option>
                      <option value="completed">Completed</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2.5 pr-4">Company</th>
                        <th className="py-2.5 pr-4">From App</th>
                        <th className="py-2.5 pr-4">To App</th>
                        <th className="py-2.5 pr-4">Status / Risk</th>
                        <th className="py-2.5 pr-4">Timestamp</th>
                        <th className="py-2.5 text-right">Review</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {transfers.map((t) => (
                        <tr key={t.id}>
                          <td className="py-2.5 pr-4">
                            <div className="font-semibold">{t.companyName}</div>
                            <div className="font-mono text-[11px] text-slate-500">{t.initiatedByEmail}</div>
                          </td>
                          <td className="py-2.5 pr-4">
                            <div>{t.oldAppName}</div>
                            <div className="font-mono text-[11px] text-slate-500">{t.oldPlatform} · {t.oldIdentifier}</div>
                          </td>
                          <td className="py-2.5 pr-4">
                            <div>{t.newAppName}</div>
                            <div className="font-mono text-[11px] text-slate-500">{t.newPlatform} · {t.newIdentifier}</div>
                          </td>
                          <td className="py-2.5 pr-4 font-mono">
                            <div className={`uppercase font-semibold ${
                              t.status === 'completed' ? 'text-emerald-600' : t.status === 'rejected' ? 'text-red-600' : 'text-amber-600'
                            }`}>{t.status}</div>
                            {t.suspiciousFlag && <div className="text-[11px] text-red-600">High transfer frequency</div>}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-slate-500">{new Date(t.createdAt).toLocaleString()}</td>
                          <td className="py-2.5 text-right space-x-2">
                            {t.status === 'pending_approval' ? (
                              <>
                                <button
                                  onClick={async () => {
                                    await apiFetch(`/api/admin/transfers/${t.id}/approve`, { method: 'POST' });
                                    setSuccessMsg(`Approved transfer #${t.id}.`);
                                    await loadAdminData();
                                  }}
                                  className="text-emerald-600 hover:underline font-medium"
                                >
                                  Approve
                                </button>
                                <button
                                  onClick={() => {
                                    setTransferRejectTarget(t);
                                    setTransferRejectReason('');
                                  }}
                                  className="text-red-600 hover:underline font-medium"
                                >
                                  Reject
                                </button>
                              </>
                            ) : (
                              <span className="text-slate-400 font-mono">{t.reason}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {transferRejectTarget && (
                  <div className="p-4 rounded-lg border border-red-300 bg-red-50/40 flex flex-wrap gap-2 items-center text-xs">
                    <span className="font-semibold">Reject Transfer #{transferRejectTarget.id}:</span>
                    <input
                      value={transferRejectReason}
                      onChange={(e) => setTransferRejectReason(e.target.value)}
                      placeholder="Mandatory rejection reason"
                      className="flex-1 min-w-48 px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/transfers/${transferRejectTarget.id}/reject`, {
                          method: 'POST',
                          body: JSON.stringify({ rejectionReason: transferRejectReason }),
                        });
                        setTransferRejectTarget(null);
                        setSuccessMsg('Transfer rejected.');
                        await loadAdminData();
                      }}
                      className="px-3 py-1.5 bg-red-600 text-white font-semibold rounded-lg"
                    >
                      Confirm Reject
                    </button>
                    <button onClick={() => setTransferRejectTarget(null)} className="text-slate-500 px-2">Cancel</button>
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="text-base font-semibold mb-4">All Client Applications ({applications.length})</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-4">Company</th>
                        <th className="py-2 pr-4">Application</th>
                        <th className="py-2 pr-4">Primary Platform & ID</th>
                        <th className="py-2 pr-4">Registered Platforms</th>
                        <th className="py-2">Binding State</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {applications.map((a) => (
                        <tr key={a.id}>
                          <td className="py-2 pr-4 font-medium">{a.companyName}</td>
                          <td className="py-2 pr-4">{a.name}</td>
                          <td className="py-2 pr-4 font-mono">{a.primaryPlatform} · {a.bundleId}</td>
                          <td className="py-2 pr-4 font-mono">{a.registeredPlatforms?.length || 0}</td>
                          <td className={`py-2 font-mono uppercase font-semibold ${
                            a.isActiveBinding && a.status === 'active' ? 'text-emerald-600' : 'text-slate-400'
                          }`}>
                            {a.isActiveBinding ? `ACTIVE BOUND (${a.status})` : a.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Verifications, 1:N Duplicate Alerts (Full Cross-Client Owner View), Devices */}
          {tab === 'verifications' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold">1:N Duplicate Face Alerts (Owner Oversight)</h2>
                    <p className="text-xs text-slate-500">Full internal visibility across both same-client and cross-client duplicate detections.</p>
                  </div>
                </div>
                {duplicateAlerts.length === 0 ? (
                  <p className="text-xs text-slate-500">No duplicate face alerts recorded.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-4">Attempted (Company / User)</th>
                          <th className="py-2 pr-4">Matched (Company / User)</th>
                          <th className="py-2 pr-4">Scope & Similarity</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 text-right">Review</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {duplicateAlerts.map((da) => (
                          <tr key={da.id}>
                            <td className="py-2.5 pr-4">
                              <div className="font-semibold">{da.companyName}</div>
                              <div className="font-mono text-slate-500">{da.attemptedExternalUserId} ({da.appName})</div>
                            </td>
                            <td className="py-2.5 pr-4">
                              <div className="font-semibold">{da.matchedCompanyName}</div>
                              <div className="font-mono text-slate-500">{da.matchedExternalUserId} ({da.matchedAppName})</div>
                            </td>
                            <td className="py-2.5 pr-4 font-mono tabular-nums">
                              <div className="uppercase font-semibold text-amber-600">{da.scope}</div>
                              <div>{(da.similarityScore * 100).toFixed(1)}% (th {(da.thresholdUsed * 100).toFixed(0)}%)</div>
                            </td>
                            <td className="py-2.5 pr-4 font-mono uppercase">{da.reviewStatus}</td>
                            <td className="py-2.5 text-right space-x-2">
                              <button
                                onClick={async () => {
                                  await apiFetch(`/api/admin/duplicate-alerts/${da.id}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ reviewStatus: 'resolved', reviewerNotes: 'Reviewed by Owner' }),
                                  });
                                  await loadAdminData();
                                }}
                                className="text-emerald-600 hover:underline font-medium"
                              >
                                Resolve
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-semibold">Global Face Verification Stream</h2>
                  <div className="flex gap-2 text-xs">
                    <input
                      value={verifSearch}
                      onChange={(e) => setVerifSearch(e.target.value)}
                      placeholder="Search company, user ID, requestId..."
                      className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                    <select
                      value={verifFilter}
                      onChange={(e) => setVerifFilter(e.target.value)}
                      className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    >
                      <option value="all">All Outcomes</option>
                      <option value="passed">Passed</option>
                      <option value="failed">Failed</option>
                      <option value="blocked">Blocked</option>
                    </select>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono tabular-nums">
                    <thead className="border-b border-slate-200 text-slate-500 font-sans">
                      <tr>
                        <th className="py-2 pr-4">Company / App</th>
                        <th className="py-2 pr-4">User ID</th>
                        <th className="py-2 pr-4">Type · Platform</th>
                        <th className="py-2 pr-4">Score · GPS</th>
                        <th className="py-2 pr-4">Outcome</th>
                        <th className="py-2">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {verifications.slice(0, 50).map((v) => (
                        <tr key={v.id}>
                          <td className="py-2 pr-4 font-sans">
                            <div className="font-semibold">{v.companyName}</div>
                            <div className="text-[11px] text-slate-500">{v.appName}</div>
                          </td>
                          <td className="py-2 pr-4">{v.externalUserId}</td>
                          <td className="py-2 pr-4 capitalize">{v.sessionType} · {v.platform}</td>
                          <td className="py-2 pr-4">
                            {v.similarityScore !== null ? `${(v.similarityScore * 100).toFixed(1)}%` : '—'} · {v.gpsStatus || 'none'}
                          </td>
                          <td className={`py-2 pr-4 uppercase font-semibold ${v.status === 'passed' ? 'text-emerald-600' : 'text-red-600'}`}>
                            {v.status} {v.errorCode ? `(${v.errorCode})` : ''}
                          </td>
                          <td className="py-2 text-slate-500">{new Date(v.createdAt).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="text-base font-semibold mb-4">Registered SDK Devices & GPS Oversight</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-4">Company / App</th>
                        <th className="py-2 pr-4">Device Fingerprint</th>
                        <th className="py-2 pr-4">Platform · SDK</th>
                        <th className="py-2 pr-4">Last Seen</th>
                        <th className="py-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {devices.map((d) => (
                        <tr key={d.id}>
                          <td className="py-2 pr-4">
                            <div className="font-semibold">{d.companyName}</div>
                            <div className="text-slate-500">{d.appName}</div>
                          </td>
                          <td className="py-2 pr-4 font-mono">{d.deviceFingerprint}</td>
                          <td className="py-2 pr-4 font-mono">{d.platform} · v{d.sdkVersion}</td>
                          <td className="py-2 pr-4 font-mono text-slate-500">{new Date(d.lastSeenAt).toLocaleString()}</td>
                          <td className="py-2 text-right">
                            <button
                              onClick={async () => {
                                await apiFetch(`/api/admin/devices/${d.id}/revoke`, {
                                  method: 'POST',
                                  body: JSON.stringify({ isBlocked: !d.isBlocked }),
                                });
                                await loadAdminData();
                              }}
                              className={`font-medium hover:underline ${d.isBlocked ? 'text-emerald-600' : 'text-red-600'}`}
                            >
                              {d.isBlocked ? 'Unblock' : 'Block Device'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Deletion Requests Console */}
          {tab === 'deletions' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 px-4">Code · Company</th>
                      <th className="py-3 px-4">External User ID</th>
                      <th className="py-3 px-4">Reason & Explanation</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {deletionRequests.map((dr) => (
                      <tr key={dr.id}>
                        <td className="py-3 px-4">
                          <div className="font-mono font-bold">{dr.requestCode}</div>
                          <div className="text-slate-500">{dr.companyName} · {dr.requesterEmail}</div>
                        </td>
                        <td className="py-3 px-4 font-mono">{dr.externalUserId}</td>
                        <td className="py-3 px-4">
                          <div className="font-medium">{dr.reasonCode}</div>
                          <div className="text-slate-500">{dr.explanation || '—'}</div>
                        </td>
                        <td className={`py-3 px-4 font-mono uppercase font-semibold ${
                          dr.status === 'completed' || dr.status === 'approved'
                            ? 'text-emerald-600'
                            : dr.status === 'rejected'
                              ? 'text-red-600'
                              : 'text-amber-600'
                        }`}>
                          {dr.status}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            onClick={() => {
                              setReviewDeletion(dr);
                              setDelAdminNotes(dr.adminResponse || '');
                              setDelRejectReason(dr.rejectionReason || '');
                              setDelEraseTemplates(true);
                            }}
                            className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium"
                          >
                            <Eye className="w-3.5 h-3.5" /> Inspect & Act
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {reviewDeletion && (
                <div className="bg-white border border-slate-300 rounded-xl p-6 space-y-4 text-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold">
                      Review Deletion Request {reviewDeletion.requestCode} — {reviewDeletion.companyName}
                    </h3>
                    <button onClick={() => setReviewDeletion(null)} className="text-slate-500">Close</button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <div><strong>External User ID:</strong> <span className="font-mono">{reviewDeletion.externalUserId}</span></div>
                      <div><strong>Reason Code:</strong> {reviewDeletion.reasonCode}</div>
                      <div><strong>Client Explanation:</strong> {reviewDeletion.explanation || 'None provided'}</div>
                      <div><strong>Requester:</strong> {reviewDeletion.requesterEmail}</div>
                    </div>
                    <div className="space-y-2">
                      <input
                        value={delAdminNotes}
                        onChange={(e) => setDelAdminNotes(e.target.value)}
                        placeholder="Owner response / compliance note"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                      <input
                        value={delRejectReason}
                        onChange={(e) => setDelRejectReason(e.target.value)}
                        placeholder="Rejection reason (mandatory if rejecting)"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                      <label className="inline-flex items-center gap-2">
                        <input type="checkbox" checked={delEraseTemplates} onChange={(e) => setDelEraseTemplates(e.target.checked)} />
                        Permanently erase matching encrypted Face Templates on Approve
                      </label>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2.5 pt-2">
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/deletion-requests/${reviewDeletion.id}/review`, {
                          method: 'POST',
                          body: JSON.stringify({ action: 'under_review', adminResponse: delAdminNotes }),
                        });
                        setReviewDeletion(null);
                        setSuccessMsg('Marked deletion request under review.');
                        await loadAdminData();
                      }}
                      className="px-3.5 py-2 font-semibold border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      Mark Under Review
                    </button>
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/deletion-requests/${reviewDeletion.id}/review`, {
                          method: 'POST',
                          body: JSON.stringify({
                            action: 'approve',
                            adminResponse: delAdminNotes || 'Approved and completed by INCORRUPT PRIVATE LIMITED.',
                            eraseBiometricTemplate: delEraseTemplates,
                          }),
                        });
                        setReviewDeletion(null);
                        setSuccessMsg('Deletion request approved and biometric erasure executed.');
                        await loadAdminData();
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold bg-emerald-600 text-white rounded-lg"
                    >
                      <Check className="w-3.5 h-3.5" /> Approve & Complete Erasure
                    </button>
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/deletion-requests/${reviewDeletion.id}/review`, {
                          method: 'POST',
                          body: JSON.stringify({
                            action: 'reject',
                            rejectionReason: delRejectReason,
                            adminResponse: delAdminNotes,
                          }),
                        });
                        setReviewDeletion(null);
                        setSuccessMsg('Deletion request rejected.');
                        await loadAdminData();
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold bg-red-600 text-white rounded-lg"
                    >
                      <X className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Complete Subscription Plan Management */}
          {tab === 'plans' && (
            <PlanManagementModule
              plans={plans}
              planHistory={planHistory}
              apiFetch={apiFetch}
              loadAdminData={loadAdminData}
              setErrorMsg={setErrorMsg}
              setSuccessMsg={setSuccessMsg}
            />
          )}

          {/* Payments */}
          {tab === 'payments' && (
            <div className="space-y-4">
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
                {['pending', 'approved', 'rejected', ''].map((st) => (
                  <button
                    key={st || 'all'}
                    onClick={() => setPaymentFilter(st)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize ${
                      paymentFilter === st
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st || 'All'}
                  </button>
                ))}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 px-4">Company</th>
                      <th className="py-3 px-4">Plan</th>
                      <th className="py-3 px-4">Amount</th>
                      <th className="py-3 px-4">Method & Ref</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPayments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-3 px-4 font-semibold">{p.companyName}</td>
                        <td className="py-3 px-4">{p.planName}</td>
                        <td className="py-3 px-4 font-mono tabular-nums">${(p.amountCents / 100).toFixed(2)}</td>
                        <td className="py-3 px-4 font-mono">{p.methodLabel} · {p.transactionRef}</td>
                        <td className="py-3 px-4 uppercase font-semibold">{p.status}</td>
                        <td className="py-3 px-4 text-right">
                          <button
                            onClick={() => {
                              setReviewPayment(p);
                              setAdminNotes(p.adminNotes || '');
                              setRejectReason(p.rejectionReason || '');
                            }}
                            className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium"
                          >
                            <Eye className="w-3.5 h-3.5" /> Inspect
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {reviewPayment && (
                <div className="bg-white border border-slate-300 rounded-xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold">
                      Inspect Payment #{reviewPayment.id} — {reviewPayment.companyName}
                    </h3>
                    <button onClick={() => setReviewPayment(null)} className="text-xs text-slate-500">Close</button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <div className="text-xs text-slate-500 mb-2">Uploaded Payment Screenshot</div>
                      <img src={reviewPayment.screenshotData} alt="Receipt Screenshot" referrerPolicy="no-referrer" className="max-h-72 rounded-lg border border-slate-200 object-contain" />
                    </div>
                    <div className="space-y-3 text-xs">
                      <div className="font-mono">Plan: {reviewPayment.planName} · ${(reviewPayment.amountCents / 100).toFixed(2)} {reviewPayment.currency}</div>
                      <div className="font-mono">Transaction Ref: {reviewPayment.transactionRef}</div>
                      <input value={adminNotes} onChange={(e) => setAdminNotes(e.target.value)} placeholder="Admin verification notes" className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
                      <input value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Rejection reason (required if rejecting)" className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
                      {reviewPayment.status === 'pending' && (
                        <div className="flex gap-3 pt-2">
                          <button
                            onClick={async () => {
                              await apiFetch(`/api/admin/payments/${reviewPayment.id}/approve`, {
                                method: 'POST',
                                body: JSON.stringify({ adminNotes }),
                              });
                              setReviewPayment(null);
                              setSuccessMsg('Payment approved and subscription/license activated.');
                              await loadAdminData();
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                          >
                            <Check className="w-3.5 h-3.5" /> Approve & Activate
                          </button>
                          <button
                            onClick={async () => {
                              await apiFetch(`/api/admin/payments/${reviewPayment.id}/reject`, {
                                method: 'POST',
                                body: JSON.stringify({ rejectionReason: rejectReason, adminNotes }),
                              });
                              setReviewPayment(null);
                              setSuccessMsg('Payment rejected.');
                              await loadAdminData();
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold bg-red-600 text-white rounded-lg hover:bg-red-700"
                          >
                            <X className="w-3.5 h-3.5" /> Reject
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Payment Methods */}
          {tab === 'methods' && (
            <div className="space-y-4">
              {methods.map((m) => (
                <div key={m.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold">{m.label} ({m.type})</h3>
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/payment-methods/${m.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ enabled: !m.enabled }),
                        });
                        await loadAdminData();
                      }}
                      className={`text-xs font-semibold ${m.enabled ? 'text-emerald-600' : 'text-slate-400'}`}
                    >
                      {m.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <input
                      defaultValue={m.accountIdentifier}
                      onBlur={async (e) => {
                        if (e.target.value !== m.accountIdentifier) {
                          await apiFetch(`/api/admin/payment-methods/${m.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ accountIdentifier: e.target.value }),
                          });
                          setSuccessMsg('Payment identifier saved.');
                        }
                      }}
                      className="px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                    <input type="file" accept="image/*" onChange={(e) => handleMethodQrUpload(m.id, e.target.files?.[0])} className="text-xs" />
                  </div>
                  {m.qrImageUrl && <img src={m.qrImageUrl} alt="QR" className="w-24 h-24 rounded border border-slate-200 bg-white p-1" />}
                </div>
              ))}
            </div>
          )}

          {/* Licenses */}
          {tab === 'licenses' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Company / Bound App</th>
                    <th className="py-3 px-4">License Key</th>
                    <th className="py-3 px-4">Tier · Transfers</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {licenses.map((l) => (
                    <tr key={l.id}>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{l.companyName}</div>
                        <div className="text-slate-500">{l.appName} ({l.appIdentifier})</div>
                      </td>
                      <td className="py-3 px-4 font-mono">{l.licenseKey}</td>
                      <td className="py-3 px-4 font-mono uppercase">{l.tier} · {l.transferCount ?? 0}/{l.maxTransferCount ?? 5}</td>
                      <td className={`py-3 px-4 uppercase font-semibold ${l.status === 'active' ? 'text-emerald-600' : 'text-red-600'}`}>{l.status}</td>
                      <td className="py-3 px-4 text-right space-x-2">
                        <button
                          onClick={async () => {
                            await apiFetch(`/api/admin/licenses/${l.id}/status`, {
                              method: 'POST',
                              body: JSON.stringify({ status: l.status === 'active' ? 'revoked' : 'active', revokedReason: 'Owner action' }),
                            });
                            await loadAdminData();
                          }}
                          className="text-red-600 hover:underline"
                        >
                          {l.status === 'active' ? 'Revoke' : 'Reactivate'}
                        </button>
                        <button
                          onClick={async () => {
                            await apiFetch(`/api/admin/licenses/${l.id}/status`, {
                              method: 'POST',
                              body: JSON.stringify({ extendDays: 30, status: 'active' }),
                            });
                            setSuccessMsg('License extended by 30 days.');
                            await loadAdminData();
                          }}
                          className="text-blue-600 hover:underline"
                        >
                          +30d
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* API Keys Oversight */}
          {tab === 'keys' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Company / Bound App</th>
                    <th className="py-3 px-4">Key Name</th>
                    <th className="py-3 px-4">Environment</th>
                    <th className="py-3 px-4">Masked Prefix</th>
                    <th className="py-3 px-4">Last Used / Created</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {apiKeys.map((k) => (
                    <tr key={k.id}>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{k.companyName}</div>
                        <div className="text-slate-500">{k.appName}</div>
                      </td>
                      <td className="py-3 px-4 font-medium">{k.name}</td>
                      <td className="py-3 px-4 capitalize font-mono">{k.environment}</td>
                      <td className="py-3 px-4 font-mono">{k.keyPrefix}...</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                        <div>{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : 'Never used'}</div>
                        <div className="text-[11px]">{new Date(k.createdAt).toLocaleDateString()}</div>
                      </td>
                      <td className={`py-3 px-4 uppercase font-semibold ${k.status === 'active' ? 'text-emerald-600' : 'text-red-600'}`}>{k.status}</td>
                      <td className="py-3 px-4 text-right">
                        {k.status === 'active' && (
                          <button
                            onClick={async () => {
                              await apiFetch(`/api/admin/api-keys/${k.id}/revoke`, { method: 'POST' });
                              setSuccessMsg('API key revoked by Owner.');
                              await loadAdminData();
                            }}
                            className="text-red-600 hover:underline font-medium"
                          >
                            Revoke Key
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Testing Lab, Duplicate Thresholds & SDK Versions */}
          {tab === 'labconfig' && (
            <div className="space-y-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await saveSettings(
                    {
                      ...labConfig,
                      defaultMatchThreshold: Number(labConfig.defaultMatchThreshold),
                      duplicateSimilarityThreshold: Number(labConfig.duplicateSimilarityThreshold),
                      crossClientDuplicateThreshold: Number(labConfig.crossClientDuplicateThreshold),
                      gpsDefaultRadiusM: Number(labConfig.gpsDefaultRadiusM),
                      gpsAccuracyThresholdM: Number(labConfig.gpsAccuracyThresholdM),
                      maxChallengeRetries: Number(labConfig.maxChallengeRetries),
                      challengeTimeoutMs: Number(labConfig.challengeTimeoutMs),
                    },
                    'Global Testing Lab & Duplicate thresholds saved.'
                  );
                }}
                className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
              >
                <h2 className="text-base font-semibold">Biometric Thresholds, Duplicate Governance & Testing Lab Defaults</h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <div>
                    <label className="block text-slate-500 mb-1">Default Match Threshold (1:1)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.5"
                      max="0.98"
                      value={labConfig.defaultMatchThreshold}
                      onChange={(e) => setLabConfig({ ...labConfig, defaultMatchThreshold: e.target.value })}
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Same-Client Duplicate Threshold (1:N)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.6"
                      max="0.98"
                      value={labConfig.duplicateSimilarityThreshold ?? 0.88}
                      onChange={(e) => setLabConfig({ ...labConfig, duplicateSimilarityThreshold: e.target.value })}
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Cross-Client Duplicate Threshold (1:N)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.6"
                      max="0.98"
                      value={labConfig.crossClientDuplicateThreshold ?? 0.9}
                      onChange={(e) => setLabConfig({ ...labConfig, crossClientDuplicateThreshold: e.target.value })}
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <div>
                    <label className="block text-slate-500 mb-1">Default Voice Language</label>
                    <select
                      value={labConfig.defaultVoiceLanguage}
                      onChange={(e) => setLabConfig({ ...labConfig, defaultVoiceLanguage: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    >
                      <option value="en">English</option>
                      <option value="hi">Hindi</option>
                      <option value="hinglish">Hinglish</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Max Challenge Retries</label>
                    <input
                      type="number"
                      min="0"
                      max="10"
                      value={labConfig.maxChallengeRetries}
                      onChange={(e) => setLabConfig({ ...labConfig, maxChallengeRetries: e.target.value })}
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Challenge Timeout (ms)</label>
                    <input
                      type="number"
                      min="3000"
                      step="500"
                      value={labConfig.challengeTimeoutMs}
                      onChange={(e) => setLabConfig({ ...labConfig, challengeTimeoutMs: e.target.value })}
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-5 gap-4 text-xs items-end">
                  <label className="inline-flex items-center gap-2 py-2">
                    <input type="checkbox" checked={Boolean(labConfig.voiceEnabledByDefault)} onChange={(e) => setLabConfig({ ...labConfig, voiceEnabledByDefault: e.target.checked })} />
                    Voice Default On
                  </label>
                  <label className="inline-flex items-center gap-2 py-2">
                    <input type="checkbox" checked={Boolean(labConfig.gpsDefaultEnabled)} onChange={(e) => setLabConfig({ ...labConfig, gpsDefaultEnabled: e.target.checked })} />
                    GPS Default On
                  </label>
                  <label className="inline-flex items-center gap-2 py-2">
                    <input type="checkbox" checked={Boolean(labConfig.gpsDefaultRequired)} onChange={(e) => setLabConfig({ ...labConfig, gpsDefaultRequired: e.target.checked })} />
                    GPS Required Default
                  </label>
                  <div>
                    <label className="block text-slate-500 mb-1">Default Geofence Radius (m)</label>
                    <input type="number" min="10" value={labConfig.gpsDefaultRadiusM} onChange={(e) => setLabConfig({ ...labConfig, gpsDefaultRadiusM: e.target.value })} className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">GPS Accuracy Max (m)</label>
                    <input type="number" min="10" value={labConfig.gpsAccuracyThresholdM} onChange={(e) => setLabConfig({ ...labConfig, gpsAccuracyThresholdM: e.target.value })} className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
                  </div>
                </div>

                <button className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700">
                  Save Governance Defaults
                </button>
              </form>

              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h2 className="text-base font-semibold">Published SDK Versions</h2>
                <div className="space-y-3">
                  {sdkVersions.map((sv) => (
                    <div
                      key={sv.id}
                      className="p-4 rounded-lg border border-slate-200 grid grid-cols-1 md:grid-cols-4 gap-3 items-center text-xs"
                    >
                      <div className="font-semibold capitalize">{sv.platform.replace('-', ' ')}</div>
                      <input
                        defaultValue={sv.version}
                        onBlur={async (e) => {
                          if (e.target.value !== sv.version) {
                            await apiFetch(`/api/admin/sdk-versions/${sv.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ version: e.target.value }),
                            });
                            setSuccessMsg(`Updated ${sv.platform} SDK version.`);
                            await loadAdminData();
                          }
                        }}
                        className="px-2.5 py-1.5 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                      <input
                        defaultValue={sv.minCompatibleVersion}
                        onBlur={async (e) => {
                          if (e.target.value !== sv.minCompatibleVersion) {
                            await apiFetch(`/api/admin/sdk-versions/${sv.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ minCompatibleVersion: e.target.value }),
                            });
                            setSuccessMsg(`Updated ${sv.platform} min compatible version.`);
                            await loadAdminData();
                          }
                        }}
                        className="px-2.5 py-1.5 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                      <div className="text-slate-500 truncate">{sv.changelog}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Security Events & Admin Users Provisioning */}
          {tab === 'security' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="text-base font-semibold mb-4">Security Events & Unauthorized Access Attempts</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-4">Timestamp</th>
                        <th className="py-2 pr-4">Scope / Actor</th>
                        <th className="py-2 pr-4">Event Type · Severity</th>
                        <th className="py-2 pr-4">Description</th>
                        <th className="py-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {securityEvents.map((ev) => (
                        <tr key={ev.id}>
                          <td className="py-2 pr-4 font-mono text-slate-500">{new Date(ev.createdAt).toLocaleString()}</td>
                          <td className="py-2 pr-4">
                            <div className="font-medium">{ev.companyName}</div>
                            <div className="font-mono text-[11px] text-slate-500">{ev.actorEmail || ev.ipAddress || '—'}</div>
                          </td>
                          <td className="py-2 pr-4 font-mono">
                            <div className="font-semibold">{ev.eventType}</div>
                            <div className={ev.severity === 'high' || ev.severity === 'critical' ? 'text-red-600' : 'text-amber-600'}>{ev.severity}</div>
                          </td>
                          <td className="py-2 pr-4 text-slate-600 hover:text-slate-900">{ev.description}</td>
                          <td className="py-2 text-right">
                            <button
                              onClick={async () => {
                                await apiFetch(`/api/admin/security-events/${ev.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ resolved: !ev.resolved }),
                                });
                                await loadAdminData();
                              }}
                              className={`font-medium hover:underline ${ev.resolved ? 'text-emerald-600' : 'text-blue-600'}`}
                            >
                              {ev.resolved ? 'Resolved' : 'Mark Resolved'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="text-base font-semibold mb-1">User Accounts & Role Provisioning</h2>
                <p className="text-xs text-slate-500 mb-4">Only authenticated Owner accounts can grant or revoke administrative roles.</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-4">Email</th>
                        <th className="py-2 pr-4">Role</th>
                        <th className="py-2 pr-4">2FA</th>
                        <th className="py-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {adminUsers.map((u) => (
                        <tr key={u.id}>
                          <td className="py-2 pr-4 font-mono">{u.email}</td>
                          <td className="py-2 pr-4">
                            <select
                              value={u.role}
                              onChange={async (e) => {
                                await apiFetch('/api/admin/admin-users', {
                                  method: 'POST',
                                  body: JSON.stringify({ userId: u.id, role: e.target.value }),
                                });
                                setSuccessMsg(`Updated role for ${u.email}.`);
                                await loadAdminData();
                              }}
                              className="px-2 py-1 font-mono bg-white border border-slate-300 rounded focus:outline-none focus:border-blue-600"
                            >
                              <option value="company_owner">company_owner</option>
                              <option value="developer">developer</option>
                              <option value="super_admin">super_admin</option>
                            </select>
                          </td>
                          <td className="py-2 pr-4 font-mono">{u.totpEnabled ? 'Enabled' : 'Off'}</td>
                          <td className="py-2 text-right">
                            <button
                              onClick={async () => {
                                await apiFetch('/api/admin/admin-users', {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    userId: u.id,
                                    status: u.status === 'active' ? 'suspended' : 'active',
                                  }),
                                });
                                await loadAdminData();
                              }}
                              className={u.status === 'active' ? 'text-emerald-600' : 'text-red-600'}
                            >
                              {u.status}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Company Profile & Public Contact Settings */}
          {tab === 'company-profile' && (
            <CompanyProfileSettingsPanel
              apiFetch={apiFetch}
              setErrorMsg={setErrorMsg}
              setSuccessMsg={setSuccessMsg}
            />
          )}

          {/* Website Enquiries */}
          {tab === 'enquiries' && (
            <WebsiteEnquiriesPanel
              apiFetch={apiFetch}
              loadAdminData={loadAdminData}
              setErrorMsg={setErrorMsg}
              setSuccessMsg={setSuccessMsg}
            />
          )}

          {/* Docs Manager */}
          {tab === 'docs' && (
            <div className="space-y-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiFetch('/api/admin/docs', {
                    method: 'POST',
                    body: JSON.stringify({
                      title: docTitle,
                      category: docCat,
                      sdkPlatform: docPlatform,
                      contentMarkdown: docContent,
                      codeExample: docCode,
                    }),
                  });
                  setDocTitle('');
                  setDocContent('');
                  setDocCode('');
                  setSuccessMsg('Documentation published.');
                  await loadAdminData();
                }}
                className="bg-white border border-slate-200 rounded-xl p-6 space-y-3"
              >
                <h2 className="text-base font-semibold">Publish Documentation Article</h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input required value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="Title" className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
                  <input value={docCat} onChange={(e) => setDocCat(e.target.value)} placeholder="Category" className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
                  <select value={docPlatform} onChange={(e) => setDocPlatform(e.target.value)} className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600">
                    <option value="all">All Platforms</option>
                    <option value="web">Web</option>
                    <option value="android">Android</option>
                    <option value="ios">iOS</option>
                    <option value="flutter">Flutter</option>
                    <option value="react-native">React Native</option>
                  </select>
                </div>
                <textarea required rows={4} value={docContent} onChange={(e) => setDocContent(e.target.value)} placeholder="Markdown documentation body..." className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
                <textarea rows={3} value={docCode} onChange={(e) => setDocCode(e.target.value)} placeholder="Code example (optional)..." className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
                <button className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg">Publish Article</button>
              </form>

              <div className="space-y-3">
                {docs.map((d) => (
                  <div key={d.id} className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-semibold text-sm">{d.title}</div>
                      <div className="text-slate-500">{d.category} · {d.sdkPlatform} · v{d.sdkVersion}</div>
                    </div>
                    <div className="space-x-3">
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/docs/${d.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ published: !d.published }),
                          });
                          await loadAdminData();
                        }}
                        className="text-blue-600 hover:underline"
                      >
                        {d.published ? 'Unpublish' : 'Publish'}
                      </button>
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/docs/${d.id}`, { method: 'DELETE' });
                          await loadAdminData();
                        }}
                        className="text-red-600 hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Demo Verification Management */}
          {tab === 'demo-verifications' && (
            <DemoVerificationModule onStatsChanged={loadAdminData} />
          )}

          {/* Support Desk */}
          {tab === 'tickets' && (
            <div className="space-y-4">
              {tickets.map((t) => (
                <div key={t.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold">{t.subject}</h3>
                      <div className="text-xs text-slate-500">{t.companyName} · {t.status}</div>
                    </div>
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/tickets/${t.id}/reply`, {
                          method: 'POST',
                          body: JSON.stringify({ status: 'resolved' }),
                        });
                        await loadAdminData();
                      }}
                      className="text-xs text-emerald-600 hover:underline"
                    >
                      Mark Resolved
                    </button>
                  </div>
                  <div className="space-y-2 text-xs">
                    {t.messages?.map((m: any) => (
                      <div key={m.id} className="p-2.5 rounded bg-slate-50 border border-slate-200">
                        <span className="font-semibold">{m.senderRole}: </span>
                        {m.message}
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={replyText[t.id] || ''}
                      onChange={(e) => setReplyText((prev) => ({ ...prev, [t.id]: e.target.value }))}
                      placeholder="Reply as INCORRUPT PRIVATE LIMITED Owner..."
                      className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/tickets/${t.id}/reply`, {
                          method: 'POST',
                          body: JSON.stringify({ message: replyText[t.id] }),
                        });
                        setReplyText((prev) => ({ ...prev, [t.id]: '' }));
                        await loadAdminData();
                      }}
                      className="px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded-lg"
                    >
                      Reply
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Audit Logs */}
          {tab === 'audit' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="border-b border-slate-200 text-slate-500 font-sans">
                  <tr>
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4">Actor</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Resource</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 px-4 text-slate-500">{new Date(a.createdAt).toLocaleString()}</td>
                      <td className="py-2.5 px-4">{a.actorEmail || a.actorUid} ({a.actorRole})</td>
                      <td className="py-2.5 px-4 font-semibold">{a.action}</td>
                      <td className="py-2.5 px-4">{a.resourceType} #{a.resourceId}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
