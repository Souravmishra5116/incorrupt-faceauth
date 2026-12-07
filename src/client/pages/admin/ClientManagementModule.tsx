import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  X,
  AlertTriangle,
  Eye,
  Edit3,
  ArrowUpDown,
  ShieldBan,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { COUNTRIES, DIAL_CODE_OPTIONS } from '../../../shared/countries';

interface ClientManagementProps {
  plans: any[];
  apiFetch: <T = unknown>(path: string, options?: RequestInit) => Promise<T>;
  loadAdminData: () => Promise<void>;
  setErrorMsg: (msg: string) => void;
  setSuccessMsg: (msg: string) => void;
}

type DrawerTab = 'profile' | 'payments' | 'license' | 'keys' | 'apps' | 'activity';

const PLATFORMS = ['web', 'android', 'ios', 'flutter', 'react-native'];

export function ClientManagementModule({
  plans,
  apiFetch,
  loadAdminData,
  setErrorMsg,
  setSuccessMsg,
}: ClientManagementProps) {
  const [rows, setRows] = useState<any[]>([]);
  const [loadingRows, setLoadingRows] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [pagination, setPagination] = useState({ total: 0, page: 1, pageSize: 20, totalPages: 1 });

  const [openMenuId, setOpenMenuId] = useState<number | null>(null);

  // Details Drawer State
  const [detailsData, setDetailsData] = useState<any>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('profile');

  // Edit Registration Info Modal
  const [editTarget, setEditTarget] = useState<any>(null);
  const [editClientName, setEditClientName] = useState('');
  const [editCompanyName, setEditCompanyName] = useState('');
  const [editAppName, setEditAppName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editBillingEmail, setEditBillingEmail] = useState('');
  const [editMobileCode, setEditMobileCode] = useState('');
  const [editMobileNum, setEditMobileNum] = useState('');
  const [editCountry, setEditCountry] = useState('');
  const [editGst, setEditGst] = useState('');
  const [editWebsite, setEditWebsite] = useState('');
  const [editRetention, setEditRetention] = useState('90');
  const [editReason, setEditReason] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  // Manual Subscription Change / Upgrade / Downgrade / Extend Modal
  const [subTarget, setSubTarget] = useState<any>(null);
  const [subAction, setSubAction] = useState<'change' | 'upgrade' | 'downgrade' | 'extend' | 'custom_assign'>('change');
  const [subPlanId, setSubPlanId] = useState<number>(0);
  const [subTiming, setSubTiming] = useState<'immediate' | 'next_renewal'>('immediate');
  const [subStartsAt, setSubStartsAt] = useState('');
  const [subExpiresAt, setSubExpiresAt] = useState('');
  const [subExtendDays, setSubExtendDays] = useState('');
  const [subCustomPriceUsd, setSubCustomPriceUsd] = useState('');
  const [subApiLimit, setSubApiLimit] = useState('50000');
  const [subAuthLimit, setSubAuthLimit] = useState('15000');
  const [subEnrollLimit, setSubEnrollLimit] = useState('5000');
  const [subDeviceLimit, setSubDeviceLimit] = useState('500');
  const [subAppLimit, setSubAppLimit] = useState('1');
  const [subTransferLimit, setSubTransferLimit] = useState('5');
  const [subPlatforms, setSubPlatforms] = useState<string[]>([...PLATFORMS]);
  const [subGps, setSubGps] = useState(true);
  const [subLiveness, setSubLiveness] = useState(true);
  const [subDuplicate, setSubDuplicate] = useState(true);
  const [subVoice, setSubVoice] = useState(true);
  const [subAdminNotes, setSubAdminNotes] = useState('');
  const [subReason, setSubReason] = useState('');
  const [subSaving, setSubSaving] = useState(false);

  // Status Action Modal (Activate / Suspend / Block / Unblock)
  const [statusModal, setStatusModal] = useState<{
    company: any;
    action: 'activate' | 'suspend' | 'block' | 'unblock';
  } | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusSaving, setStatusSaving] = useState(false);

  // Safe Delete Modal
  const [deleteModal, setDeleteModal] = useState<{ company: any; preview: any | null } | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteSaving, setDeleteSaving] = useState(false);

  const fetchCompanies = useCallback(async () => {
    setLoadingRows(true);
    try {
      const qs = new URLSearchParams({
        search,
        status: statusFilter,
        planId: planFilter,
        sortBy,
        sortOrder,
        page: String(page),
        pageSize: String(pageSize),
      });
      const res = await apiFetch<any>(`/api/admin/companies?${qs.toString()}`);
      setRows(res.companies || []);
      if (res.pagination) setPagination(res.pagination);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load clients');
    } finally {
      setLoadingRows(false);
    }
  }, [apiFetch, page, pageSize, planFilter, search, setErrorMsg, sortBy, sortOrder, statusFilter]);

  useEffect(() => {
    fetchCompanies();
  }, [fetchCompanies]);

  const openDetailsDrawer = async (companyId: number, initialTab: DrawerTab = 'profile') => {
    setOpenMenuId(null);
    setDrawerTab(initialTab);
    setDetailsLoading(true);
    try {
      const res = await apiFetch<any>(`/api/admin/companies/${companyId}/details`);
      setDetailsData(res);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load client details');
    } finally {
      setDetailsLoading(false);
    }
  };

  const openEditModal = (c: any) => {
    setOpenMenuId(null);
    setEditTarget(c);
    setEditClientName(c.clientName || '');
    setEditCompanyName(c.name || '');
    setEditAppName(c.registeredApplicationName || c.boundAppName || '');
    setEditEmail(c.email || '');
    setEditBillingEmail(c.billingEmail || '');
    setEditMobileCode(c.mobileCountryCode || '+91');
    setEditMobileNum(c.mobileNumber || '');
    setEditCountry(c.country || '');
    setEditGst(c.gstNumber || '');
    setEditWebsite(c.website || '');
    setEditRetention(String(c.retentionDays || 90));
    setEditReason('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setErrorMsg('');
    setEditSaving(true);
    try {
      await apiFetch(`/api/admin/companies/${editTarget.id}/details`, {
        method: 'PATCH',
        body: JSON.stringify({
          clientName: editClientName,
          companyName: editCompanyName,
          registeredApplicationName: editAppName,
          contactEmail: editEmail,
          billingEmail: editBillingEmail,
          mobileCountryCode: editMobileCode,
          mobileNumber: editMobileNum,
          country: editCountry,
          gstNumber: editGst,
          website: editWebsite,
          retentionDays: Number(editRetention || 90),
          changeReason: editReason || 'Owner registration update',
        }),
      });
      setEditTarget(null);
      setSuccessMsg(`Updated client registration information for ${editCompanyName}.`);
      await Promise.all([fetchCompanies(), loadAdminData()]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update client info');
    } finally {
      setEditSaving(false);
    }
  };

  const applyPlanPresetToSubForm = (selectedId: number) => {
    const p = plans.find((x) => x.id === selectedId);
    if (!p) return;
    setSubPlanId(p.id);
    setSubApiLimit(String(p.apiLimitMonthly || 50000));
    setSubAuthLimit(String(p.authLimitMonthly || 15000));
    setSubEnrollLimit(String(p.enrollmentLimitMonthly || p.authLimitMonthly || 5000));
    setSubDeviceLimit(String(p.deviceLimit || 500));
    setSubAppLimit(String(p.appLimit || 1));
    setSubTransferLimit(String(p.transferLimit ?? 5));
    setSubPlatforms(Array.isArray(p.allowedPlatforms) && p.allowedPlatforms.length ? p.allowedPlatforms : [...PLATFORMS]);
    setSubGps(p.gpsEnabled !== false);
    setSubLiveness(p.livenessEnabled !== false);
    setSubDuplicate(p.duplicateDetectionEnabled !== false);
    setSubVoice(p.voiceInstructionsEnabled !== false);
  };

  const openSubModal = (c: any, action: 'change' | 'upgrade' | 'downgrade' | 'extend' | 'custom_assign') => {
    setOpenMenuId(null);
    setSubTarget(c);
    setSubAction(action);
    const defaultPlanId = c.planId || plans[0]?.id || 0;
    setSubPlanId(defaultPlanId);
    setSubTiming('immediate');
    setSubStartsAt(
      c.subscriptionStartsAt ? new Date(c.subscriptionStartsAt).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10)
    );
    setSubExpiresAt(c.subscriptionExpiresAt ? new Date(c.subscriptionExpiresAt).toISOString().slice(0, 10) : '');
    setSubExtendDays(action === 'extend' ? '30' : '');
    setSubCustomPriceUsd(
      c.customPriceCents !== null && c.customPriceCents !== undefined ? String((c.customPriceCents / 100).toFixed(2)) : ''
    );
    setSubApiLimit(String(c.apiLimitMonthly || 50000));
    setSubAuthLimit(String(c.authLimitMonthly || 15000));
    setSubEnrollLimit(String(c.enrollmentLimitMonthly || 5000));
    setSubDeviceLimit(String(c.deviceLimit || 500));
    setSubAppLimit(String(c.appLimit || 1));
    setSubTransferLimit(String(c.maxTransferCount ?? 5));
    setSubPlatforms(Array.isArray(c.allowedPlatforms) && c.allowedPlatforms.length ? c.allowedPlatforms : [...PLATFORMS]);
    setSubGps(c.gpsAccess !== false);
    setSubLiveness(c.livenessAccess !== false);
    setSubDuplicate(c.duplicateDetectionEnabled !== false);
    setSubVoice(c.voiceInstructionsEnabled !== false);
    setSubAdminNotes('');
    setSubReason('');
  };

  const handleSaveSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subTarget) return;
    setErrorMsg('');
    setSubSaving(true);
    try {
      const res = await apiFetch<any>(`/api/admin/companies/${subTarget.id}/subscription`, {
        method: 'POST',
        body: JSON.stringify({
          planId: subPlanId,
          actionType: subAction,
          applyTiming: subTiming,
          startsAt: subStartsAt ? new Date(subStartsAt).toISOString() : undefined,
          expiresAt: subExpiresAt ? new Date(subExpiresAt).toISOString() : null,
          extendDays: subExtendDays ? Number(subExtendDays) : undefined,
          customPriceCents: subCustomPriceUsd.trim() ? Math.round(Number(subCustomPriceUsd) * 100) : null,
          apiLimitMonthly: Number(subApiLimit),
          authLimitMonthly: Number(subAuthLimit),
          enrollmentLimitMonthly: Number(subEnrollLimit),
          deviceLimit: Number(subDeviceLimit),
          appLimit: Number(subAppLimit),
          maxTransferCount: Number(subTransferLimit),
          allowedPlatforms: subPlatforms,
          gpsAccess: subGps,
          livenessAccess: subLiveness,
          duplicateDetectionEnabled: subDuplicate,
          voiceInstructionsEnabled: subVoice,
          adminNotes: subAdminNotes,
          reason: subReason || `Owner ${subAction} subscription`,
        }),
      });
      setSubTarget(null);
      setSuccessMsg(
        res.scheduled
          ? `Subscription transition to ${res.plan?.name} scheduled for next renewal.`
          : `Subscription and license entitlements updated immediately for ${subTarget.name}.`
      );
      await Promise.all([fetchCompanies(), loadAdminData()]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update subscription');
    } finally {
      setSubSaving(false);
    }
  };

  const handleConfirmStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusModal) return;
    setErrorMsg('');
    setStatusSaving(true);
    try {
      const res = await apiFetch<any>(`/api/admin/companies/${statusModal.company.id}/status`, {
        method: 'POST',
        body: JSON.stringify({
          action: statusModal.action,
          reason: statusReason,
        }),
      });
      const warn = res.entitlementWarning ? ` Note: ${res.entitlementWarning}` : '';
      setSuccessMsg(`Account ${statusModal.action}ed successfully.${warn}`);
      setStatusModal(null);
      setStatusReason('');
      await Promise.all([fetchCompanies(), loadAdminData()]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update account status');
    } finally {
      setStatusSaving(false);
    }
  };

  const openSafeDelete = async (company: any) => {
    setOpenMenuId(null);
    setDeleteReason('');
    setDeleteConfirmText('');
    setDeleteModal({ company, preview: null });
    try {
      const res = await apiFetch<any>(`/api/admin/companies/${company.id}/delete-preview`);
      setDeleteModal({ company, preview: res.preview });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load deletion preview');
    }
  };

  const handleConfirmSafeDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteModal) return;
    setErrorMsg('');
    setDeleteSaving(true);
    try {
      await apiFetch(`/api/admin/companies/${deleteModal.company.id}/delete`, {
        method: 'POST',
        body: JSON.stringify({
          reason: deleteReason,
          confirmText: deleteConfirmText,
        }),
      });
      setSuccessMsg(
        `Safely deactivated ${deleteModal.company.name}. Biometric face templates erased and API keys revoked while financial/audit history was preserved.`
      );
      setDeleteModal(null);
      await Promise.all([fetchCompanies(), loadAdminData()]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Safe delete failed');
    } finally {
      setDeleteSaving(false);
    }
  };

  const toggleSort = (col: string) => {
    if (sortBy === col) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortOrder('asc');
    }
    setPage(1);
  };

  const statusColor = (st: string) => {
    switch (st) {
      case 'active':
        return 'text-emerald-600';
      case 'suspended':
      case 'pending':
        return 'text-amber-600';
      case 'blocked':
      case 'deleted':
      case 'revoked':
      case 'expired':
        return 'text-red-600';
      default:
        return 'text-slate-500';
    }
  };

  const selectedModalPlan = plans.find((p) => p.id === subPlanId) || null;

  return (
    <div className="space-y-4">
      {/* Search, Filter & Sort Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3 text-xs">
        <div className="relative flex-1 min-w-60">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search Client Name, Company, Email, Mobile, Client ID (CLT-...), Company ID (CMP-...)..."
            className="w-full pl-8 pr-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          className="px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
        >
          <option value="all">All Account Statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="blocked">Blocked</option>
          <option value="deleted">Deleted</option>
        </select>

        <select
          value={planFilter}
          onChange={(e) => {
            setPage(1);
            setPlanFilter(e.target.value);
          }}
          className="px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
        >
          <option value="all">All Subscription Plans</option>
          {plans.map((p) => (
            <option key={p.id} value={String(p.id)}>
              {p.name} ({p.billingCycle})
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => toggleSort('createdAt')}
          className="inline-flex items-center gap-1 px-3 py-2 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
          Reg Date ({sortBy === 'createdAt' ? sortOrder : 'desc'})
        </button>

        <button
          type="button"
          onClick={() => toggleSort('lastActivityAt')}
          className="inline-flex items-center gap-1 px-3 py-2 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
          Last Activity ({sortBy === 'lastActivityAt' ? sortOrder : 'desc'})
        </button>
      </div>

      {/* Complete 18-Column Client & Company Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-left text-xs whitespace-nowrap">
          <thead className="border-b border-slate-200 text-slate-500 bg-slate-50">
            <tr>
              <th className="py-3 px-3">Client ID</th>
              <th className="py-3 px-3">Company ID</th>
              <th className="py-3 px-3">
                <button type="button" onClick={() => toggleSort('clientName')} className="hover:text-slate-900 font-semibold">
                  Client Name
                </button>
              </th>
              <th className="py-3 px-3">
                <button type="button" onClick={() => toggleSort('name')} className="hover:text-slate-900 font-semibold">
                  Company Name
                </button>
              </th>
              <th className="py-3 px-3">Application Name</th>
              <th className="py-3 px-3">Email Address</th>
              <th className="py-3 px-3">Mobile Number</th>
              <th className="py-3 px-3">Country</th>
              <th className="py-3 px-3">GST Number</th>
              <th className="py-3 px-3">Selected Plan</th>
              <th className="py-3 px-3">Sub Start</th>
              <th className="py-3 px-3">Sub Expiry</th>
              <th className="py-3 px-3">License Status</th>
              <th className="py-3 px-3">API Key Status</th>
              <th className="py-3 px-3">Account Status</th>
              <th className="py-3 px-3">Registered</th>
              <th className="py-3 px-3">Last Login</th>
              <th className="py-3 px-3">Last Activity</th>
              <th className="py-3 px-3 text-right sticky right-0 bg-white">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loadingRows ? (
              <tr>
                <td colSpan={19} className="py-8 text-center text-slate-500">
                  Loading registered companies & clients...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={19} className="py-8 text-center text-slate-500">
                  No registered clients match the active filters.
                </td>
              </tr>
            ) : (
              rows.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/80">
                  <td className="py-3 px-3 font-mono font-semibold">{c.clientCode}</td>
                  <td className="py-3 px-3 font-mono">{c.companyCode}</td>
                  <td className="py-3 px-3 font-medium">{c.clientName}</td>
                  <td className="py-3 px-3 font-semibold">{c.name}</td>
                  <td className="py-3 px-3">{c.boundAppName || c.registeredApplicationName || '—'}</td>
                  <td className="py-3 px-3 font-mono text-slate-600">{c.email}</td>
                  <td className="py-3 px-3 font-mono tabular-nums">
                    {c.mobileNumber ? `${c.mobileCountryCode || ''} ${c.mobileNumber}` : '—'}
                  </td>
                  <td className="py-3 px-3">{c.country || '—'}</td>
                  <td className="py-3 px-3 font-mono">{c.gstNumber || '—'}</td>
                  <td className="py-3 px-3">
                    <div className="font-medium">{c.activePlanName}</div>
                    {c.pendingPlanName && (
                      <div className="text-[11px] text-blue-600">Next: {c.pendingPlanName}</div>
                    )}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-slate-500">
                    {c.subscriptionStartsAt ? new Date(c.subscriptionStartsAt).toLocaleDateString() : '—'}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-slate-500">
                    {c.subscriptionExpiresAt ? new Date(c.subscriptionExpiresAt).toLocaleDateString() : 'No Expiry'}
                  </td>
                  <td className={`py-3 px-3 font-mono uppercase font-semibold ${statusColor(c.licenseStatus)}`}>
                    {c.licenseStatus}
                  </td>
                  <td className="py-3 px-3 font-mono">{c.apiKeyStatus}</td>
                  <td className={`py-3 px-3 font-mono uppercase font-semibold ${statusColor(c.status)}`}>
                    {c.status}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-slate-500">
                    {new Date(c.createdAt).toLocaleDateString()}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-slate-500">
                    {c.lastLoginAt ? new Date(c.lastLoginAt).toLocaleString() : '—'}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-slate-500">
                    {c.lastActivityAt ? new Date(c.lastActivityAt).toLocaleString() : '—'}
                  </td>
                  <td className="py-3 px-3 text-right sticky right-0 bg-white">
                    <div className="relative inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openDetailsDrawer(c.id, 'profile')}
                        className="px-2 py-1 text-[11px] font-medium border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap"
                      >
                        Details
                      </button>
                      <button
                        type="button"
                        onClick={() => setOpenMenuId(openMenuId === c.id ? null : c.id)}
                        className="p-1 border border-slate-200 rounded hover:bg-slate-100"
                        aria-label={`Actions for ${c.name}`}
                      >
                        <MoreVertical className="w-3.5 h-3.5" />
                      </button>

                      {openMenuId === c.id && (
                        <div className="absolute right-0 top-8 z-40 w-56 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 text-left">
                          <button type="button" onClick={() => openDetailsDrawer(c.id, 'profile')} className="w-full px-3 py-1.5 hover:bg-slate-100 block text-slate-700">1. View Details</button>
                          <button type="button" onClick={() => openEditModal(c)} className="w-full px-3 py-1.5 hover:bg-slate-100 block text-slate-700">2. Edit Client</button>
                          <button type="button" onClick={() => openEditModal(c)} className="w-full px-3 py-1.5 hover:bg-slate-100 block text-slate-700">3. Update Client Information</button>
                          <div className="my-1 border-t border-slate-100" />
                          <button type="button" onClick={() => openSubModal(c, 'change')} className="w-full px-3 py-1.5 hover:bg-slate-100 block text-slate-700">4. Change Subscription Plan</button>
                          <button type="button" onClick={() => openSubModal(c, 'upgrade')} className="w-full px-3 py-1.5 hover:bg-slate-100 block text-slate-700">5. Upgrade Plan</button>
                          <button type="button" onClick={() => openSubModal(c, 'downgrade')} className="w-full px-3 py-1.5 hover:bg-slate-100 block text-slate-700">6. Downgrade Plan</button>
                          <button type="button" onClick={() => openSubModal(c, 'extend')} className="w-full px-3 py-1.5 hover:bg-slate-100 block text-slate-700">7. Extend Subscription</button>
                          <div className="my-1 border-t border-slate-100" />
                          {c.status !== 'active' && c.status !== 'deleted' && (
                            <button type="button" onClick={() => { setOpenMenuId(null); setStatusReason(''); setStatusModal({ company: c, action: c.status === 'blocked' ? 'unblock' : 'activate' }); }} className="w-full px-3 py-1.5 text-emerald-600 hover:bg-slate-100 block text-slate-700">
                              {c.status === 'blocked' ? '11. Unblock Account' : '8. Activate Account'}
                            </button>
                          )}
                          {c.status === 'active' && (
                            <>
                              <button type="button" onClick={() => { setOpenMenuId(null); setStatusReason(''); setStatusModal({ company: c, action: 'suspend' }); }} className="w-full px-3 py-1.5 text-amber-600 hover:bg-slate-100 block text-slate-700">
                                9. Suspend Account
                              </button>
                              <button type="button" onClick={() => { setOpenMenuId(null); setStatusReason(''); setStatusModal({ company: c, action: 'block' }); }} className="w-full px-3 py-1.5 text-red-600 hover:bg-slate-100 block text-slate-700">
                                10. Block Account
                              </button>
                            </>
                          )}
                          {c.status === 'suspended' && (
                            <button type="button" onClick={() => { setOpenMenuId(null); setStatusReason(''); setStatusModal({ company: c, action: 'block' }); }} className="w-full px-3 py-1.5 text-red-600 hover:bg-slate-100 block text-slate-700">
                              10. Block Account
                            </button>
                          )}
                          {c.status !== 'deleted' && (
                            <button type="button" onClick={() => openSafeDelete(c)} className="w-full px-3 py-1.5 text-red-600 hover:bg-red-50 block">
                              12. Delete Client / Company
                            </button>
                          )}
                          <div className="my-1 border-t border-slate-100" />
                          <button type="button" onClick={() => openDetailsDrawer(c.id, 'payments')} className="w-full px-3 py-1.5 hover:bg-slate-100 block text-slate-700">13. View Payment History</button>
                          <button type="button" onClick={() => openDetailsDrawer(c.id, 'license')} className="w-full px-3 py-1.5 hover:bg-slate-100 block text-slate-700">14. View License Details</button>
                          <button type="button" onClick={() => openDetailsDrawer(c.id, 'keys')} className="w-full px-3 py-1.5 hover:bg-slate-100 block text-slate-700">15. View API Key Status</button>
                          <button type="button" onClick={() => openDetailsDrawer(c.id, 'apps')} className="w-full px-3 py-1.5 hover:bg-slate-100 block text-slate-700">16. View Application Details</button>
                          <button type="button" onClick={() => openDetailsDrawer(c.id, 'activity')} className="w-full px-3 py-1.5 hover:bg-slate-100 block text-slate-700">17. View Activity History</button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Bar */}
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span className="font-mono tabular-nums">
          Showing {rows.length} of {pagination.total} registered companies · Page {pagination.page} of {pagination.totalPages}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded-lg disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Previous
          </button>
          <button
            type="button"
            disabled={page >= pagination.totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded-lg disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            Next <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Client Full Inspection Drawer */}
      {(detailsData || detailsLoading) && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60" role="dialog" aria-modal="true">
          <div className="w-full max-w-4xl bg-white border-l border-slate-200 h-full overflow-y-auto p-6 space-y-5 text-xs">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <div className="font-mono text-slate-500">
                  {detailsData?.company?.clientCode} · {detailsData?.company?.companyCode}
                </div>
                <h2 className="text-lg font-bold mt-0.5">
                  {detailsData?.company?.name || 'Loading Client Details...'}
                </h2>
                {detailsData?.company && (
                  <p className="text-slate-500 mt-0.5">
                    Client: {detailsData.company.clientName} · {detailsData.company.contactEmail || detailsData.company.billingEmail}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailsData(null)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {detailsLoading ? (
              <p className="text-slate-500 py-10 text-center">Loading client records...</p>
            ) : (
              detailsData && (
                <>
                  <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
                    {(
                      [
                        ['profile', 'Registration & Profile'],
                        ['payments', `Payments (${detailsData.payments?.length || 0})`],
                        ['license', 'License & Subscriptions'],
                        ['keys', `API Keys (${detailsData.apiKeys?.length || 0})`],
                        ['apps', `Applications (${detailsData.applications?.length || 0})`],
                        ['activity', 'Activity & Audit History'],
                      ] as Array<[DrawerTab, string]>
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setDrawerTab(id)}
                        className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                          drawerTab === id
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {drawerTab === 'profile' && (
                    <div className="space-y-5">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-4 rounded-xl border border-slate-200">
                        <div><span className="text-slate-500">Client Name:</span> <strong>{detailsData.company.clientName}</strong></div>
                        <div><span className="text-slate-500">Company Name:</span> <strong>{detailsData.company.name}</strong></div>
                        <div><span className="text-slate-500">Application Name:</span> {detailsData.company.registeredApplicationName || '—'}</div>
                        <div><span className="text-slate-500">Auth Email (Google):</span> <span className="font-mono">{detailsData.ownerUser?.email || detailsData.company.contactEmail}</span></div>
                        <div><span className="text-slate-500">Billing Email:</span> <span className="font-mono">{detailsData.company.billingEmail}</span></div>
                        <div><span className="text-slate-500">Mobile:</span> <span className="font-mono">{detailsData.company.mobileCountryCode} {detailsData.company.mobileNumber || '—'}</span></div>
                        <div><span className="text-slate-500">Country:</span> {detailsData.company.country}</div>
                        <div><span className="text-slate-500">GST Number:</span> <span className="font-mono">{detailsData.company.gstNumber || 'Not Provided'}</span></div>
                        <div><span className="text-slate-500">Account Status:</span> <strong className={`uppercase ${statusColor(detailsData.company.status)}`}>{detailsData.company.status}</strong></div>
                        <div><span className="text-slate-500">Registered At:</span> <span className="font-mono">{new Date(detailsData.company.createdAt).toLocaleString()}</span></div>
                        <div><span className="text-slate-500">Last Login:</span> <span className="font-mono">{detailsData.ownerUser?.lastLoginAt ? new Date(detailsData.ownerUser.lastLoginAt).toLocaleString() : '—'}</span></div>
                        <div><span className="text-slate-500">Last Activity:</span> <span className="font-mono">{detailsData.company.lastActivityAt ? new Date(detailsData.company.lastActivityAt).toLocaleString() : '—'}</span></div>
                      </div>

                      {detailsData.termsRecords?.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="font-semibold">Terms & Conditions Acceptance</h3>
                          {detailsData.termsRecords.map((tr: any) => (
                            <div key={tr.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 font-mono">
                              Version {tr.termsVersion} · Accepted {new Date(tr.acceptedAt).toLocaleString()} · {tr.userEmail}
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="space-y-2">
                        <h3 className="font-semibold">Profile Update Audit Trail ({detailsData.profileUpdateLogs?.length || 0})</h3>
                        {detailsData.profileUpdateLogs?.length === 0 ? (
                          <p className="text-slate-500">No registration profile edits recorded.</p>
                        ) : (
                          <div className="space-y-1.5">
                            {detailsData.profileUpdateLogs.map((pl: any) => (
                              <div key={pl.id} className="p-2.5 rounded-lg border border-slate-200 font-mono">
                                <span className="font-semibold">{pl.fieldName}</span>: "{pl.previousValue || '—'}" → "{pl.newValue || '—'}" · {pl.adminEmail} ({new Date(pl.createdAt).toLocaleString()})
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {drawerTab === 'payments' && (
                    <div className="space-y-2">
                      {detailsData.payments?.length === 0 ? (
                        <p className="text-slate-500">No payment records found.</p>
                      ) : (
                        <table className="w-full text-left font-mono tabular-nums">
                          <thead className="border-b border-slate-200 font-sans text-slate-500">
                            <tr>
                              <th className="py-2 pr-3">Plan</th>
                              <th className="py-2 pr-3">Amount</th>
                              <th className="py-2 pr-3">Method & Ref</th>
                              <th className="py-2 pr-3">Status</th>
                              <th className="py-2">Submitted</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {detailsData.payments.map((p: any) => (
                              <tr key={p.id}>
                                <td className="py-2 pr-3 font-sans font-medium">{p.planName}</td>
                                <td className="py-2 pr-3">${(p.amountCents / 100).toFixed(2)}</td>
                                <td className="py-2 pr-3">{p.methodLabel} · {p.transactionRef}</td>
                                <td className={`py-2 pr-3 uppercase font-semibold ${statusColor(p.status)}`}>{p.status}</td>
                                <td className="py-2 text-slate-500">{new Date(p.createdAt).toLocaleString()}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {drawerTab === 'license' && (
                    <div className="space-y-5">
                      {detailsData.license && (
                        <div className="p-4 rounded-xl border border-slate-200 space-y-2 font-mono">
                          <div className="font-sans font-semibold text-sm">Active License Entitlements</div>
                          <div>Key: {detailsData.license.licenseKey} · Tier: {detailsData.license.tier} · Status: <span className={`uppercase ${statusColor(detailsData.license.status)}`}>{detailsData.license.status}</span></div>
                          <div>API Limit: {detailsData.license.apiLimitMonthly.toLocaleString()} · Auth Limit: {detailsData.license.authLimitMonthly.toLocaleString()} · Enroll Limit: {detailsData.license.enrollmentLimitMonthly.toLocaleString()}</div>
                          <div>Devices: {detailsData.license.deviceLimit} · Apps: {detailsData.license.appLimit} · Transfers: {detailsData.license.transferCount}/{detailsData.license.maxTransferCount}</div>
                          <div>Features: GPS={String(detailsData.license.gpsAccess)} · Liveness={String(detailsData.license.livenessAccess)} · DupDetect={String(detailsData.license.duplicateDetectionEnabled)} · Voice={String(detailsData.license.voiceInstructionsEnabled)}</div>
                        </div>
                      )}

                      <div className="space-y-2">
                        <h3 className="font-semibold">Subscription History ({detailsData.subscriptions?.length || 0})</h3>
                        {detailsData.subscriptions?.map((s: any) => (
                          <div key={s.id} className="p-3 rounded-lg border border-slate-200 flex items-center justify-between">
                            <div>
                              <span className="font-semibold">{s.plan?.name}</span> ({s.plan?.billingCycle}) · <span className={`uppercase font-mono ${statusColor(s.status)}`}>{s.status}</span>
                              {s.customPriceCents !== null && s.customPriceCents !== undefined && (
                                <span className="ml-2 font-mono text-blue-600">Custom ${(s.customPriceCents / 100).toFixed(2)}</span>
                              )}
                            </div>
                            <div className="font-mono text-slate-500">
                              {new Date(s.startsAt).toLocaleDateString()} → {s.expiresAt ? new Date(s.expiresAt).toLocaleDateString() : 'No Expiry'}
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="space-y-2">
                        <h3 className="font-semibold">Subscription Change Log ({detailsData.subscriptionHistory?.length || 0})</h3>
                        {detailsData.subscriptionHistory?.map((sh: any) => (
                          <div key={sh.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono">
                            [{sh.actionType} · {sh.applyTiming}] {sh.previousPlanName} → {sh.newPlanName} · {sh.reason} ({new Date(sh.createdAt).toLocaleString()})
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {drawerTab === 'keys' && (
                    <div className="space-y-2">
                      {detailsData.apiKeys?.length === 0 ? (
                        <p className="text-slate-500">No API keys issued.</p>
                      ) : (
                        <table className="w-full text-left font-mono">
                          <thead className="border-b border-slate-200 font-sans text-slate-500">
                            <tr>
                              <th className="py-2 pr-3">Name</th>
                              <th className="py-2 pr-3">Environment</th>
                              <th className="py-2 pr-3">Prefix</th>
                              <th className="py-2 pr-3">Last Used</th>
                              <th className="py-2">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {detailsData.apiKeys.map((k: any) => (
                              <tr key={k.id}>
                                <td className="py-2 pr-3 font-sans">{k.name}</td>
                                <td className="py-2 pr-3">{k.environment}</td>
                                <td className="py-2 pr-3">{k.keyPrefix}...</td>
                                <td className="py-2 pr-3 text-slate-500">{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : 'Never'}</td>
                                <td className={`py-2 uppercase font-semibold ${statusColor(k.status)}`}>{k.status}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {drawerTab === 'apps' && (
                    <div className="space-y-3">
                      {detailsData.applications?.map((a: any) => (
                        <div key={a.id} className="p-4 rounded-xl border border-slate-200 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-sm">{a.name}</span>
                            <span className={`font-mono uppercase font-semibold ${a.isActiveBinding && a.status === 'active' ? 'text-emerald-600' : 'text-slate-500'}`}>
                              {a.isActiveBinding ? `ACTIVE BOUND (${a.status})` : a.status}
                            </span>
                          </div>
                          <div className="font-mono text-slate-500">
                            Platform: {a.primaryPlatform} · Identity: {a.bundleId} · Threshold: {a.matchThreshold}
                          </div>
                          {a.registeredPlatforms?.length > 0 && (
                            <div className="pt-1 font-mono text-[11px] text-slate-500">
                              Platforms: {a.registeredPlatforms.map((rp: any) => `${rp.platform}:${rp.appIdentifier}`).join(', ')}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {drawerTab === 'activity' && (
                    <div className="space-y-4">
                      <div>
                        <h3 className="font-semibold mb-2">Account Status History ({detailsData.statusHistory?.length || 0})</h3>
                        {detailsData.statusHistory?.length === 0 ? (
                          <p className="text-slate-500">No status changes recorded.</p>
                        ) : (
                          <div className="space-y-1.5">
                            {detailsData.statusHistory.map((st: any) => (
                              <div key={st.id} className="p-2.5 rounded-lg border border-slate-200 font-mono">
                                {st.previousStatus} → {st.newStatus} · {st.reason} · by {st.actorEmail} ({new Date(st.createdAt).toLocaleString()})
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <h3 className="font-semibold mb-2">Recent Biometric Sessions ({detailsData.recentSessions?.length || 0})</h3>
                        <div className="space-y-1.5 max-h-56 overflow-y-auto">
                          {detailsData.recentSessions?.map((s: any) => (
                            <div key={s.id} className="p-2 rounded border border-slate-100 font-mono flex justify-between">
                              <span>{s.sessionType} · {s.externalUserId} · {s.status} {s.errorCode ? `(${s.errorCode})` : ''}</span>
                              <span className="text-slate-500">{new Date(s.createdAt).toLocaleString()}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                        <h3 className="font-semibold mb-2">Workspace Audit Logs ({detailsData.recentAuditLogs?.length || 0})</h3>
                        <div className="space-y-1.5 max-h-56 overflow-y-auto">
                          {detailsData.recentAuditLogs?.map((al: any) => (
                            <div key={al.id} className="p-2 rounded border border-slate-100 font-mono flex justify-between">
                              <span>{al.action} · {al.actorEmail}</span>
                              <span className="text-slate-500">{new Date(al.createdAt).toLocaleString()}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )
            )}
          </div>
        </div>
      )}

      {/* Edit Client & Company Registration Info Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-2xl p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2"><Edit3 className="w-4 h-4" /> Edit Client & Company Information</h3>
                <p className="text-slate-500 font-mono mt-0.5">{editTarget.clientCode} · {editTarget.companyCode} (Google UID & auth identity preserved)</p>
              </div>
              <button type="button" onClick={() => setEditTarget(null)}><X className="w-4 h-4" /></button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">Client Name *</label>
                <input required value={editClientName} onChange={(e) => setEditClientName(e.target.value)} className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Company Name *</label>
                <input required value={editCompanyName} onChange={(e) => setEditCompanyName(e.target.value)} className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Application Name *</label>
                <input required value={editAppName} onChange={(e) => setEditAppName(e.target.value)} className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Contact Email</label>
                <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Billing Email</label>
                <input type="email" value={editBillingEmail} onChange={(e) => setEditBillingEmail(e.target.value)} className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Mobile Country Code & Number</label>
                <div className="flex gap-2">
                  <select
                    value={editMobileCode}
                    onChange={(e) => setEditMobileCode(e.target.value)}
                    className="w-36 px-2 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                  >
                    {editMobileCode && !DIAL_CODE_OPTIONS.some((o) => o.dialCode === editMobileCode) && (
                      <option value={editMobileCode}>{editMobileCode}</option>
                    )}
                    {DIAL_CODE_OPTIONS.map((opt) => (
                      <option key={opt.dialCode} value={opt.dialCode}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <input value={editMobileNum} onChange={(e) => setEditMobileNum(e.target.value.replace(/\D/g, ''))} placeholder="9876543210" className="flex-1 px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
                </div>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Country</label>
                <select
                  value={editCountry}
                  onChange={(e) => setEditCountry(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                >
                  {editCountry && !COUNTRIES.some((c) => c.name === editCountry) && (
                    <option value={editCountry}>{editCountry}</option>
                  )}
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.name}>
                      {c.name} ({c.dialCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">GST Number (Optional)</label>
                <input value={editGst} onChange={(e) => setEditGst(e.target.value.toUpperCase())} maxLength={15} placeholder="Leave blank if none" className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Website</label>
                <input value={editWebsite} onChange={(e) => setEditWebsite(e.target.value)} className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Biometric Retention (Days)</label>
                <input type="number" min="1" value={editRetention} onChange={(e) => setEditRetention(e.target.value)} className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Audit Reason for Edit</label>
              <input value={editReason} onChange={(e) => setEditReason(e.target.value)} placeholder="Customer requested GST/contact correction" className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditTarget(null)} className="px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50">Cancel</button>
              <button type="submit" disabled={editSaving} className="px-4 py-2 font-semibold bg-blue-600 text-white rounded-lg">
                {editSaving ? 'Saving...' : 'Save Client Information'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Client Subscription Change / Upgrade / Downgrade / Extend Modal */}
      {subTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleSaveSubscription}
            className="w-full max-w-3xl bg-white border border-slate-200 rounded-xl shadow-2xl p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold capitalize">
                  {subAction.replace('_', ' ')} Subscription — {subTarget.name}
                </h3>
                <p className="text-slate-500 font-mono mt-0.5">{subTarget.clientCode} · Current Plan: {subTarget.activePlanName}</p>
              </div>
              <button type="button" onClick={() => setSubTarget(null)}><X className="w-4 h-4" /></button>
            </div>

            {/* Before vs After Summary */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div>
                <div className="font-semibold text-slate-500">Current Entitlements</div>
                <div className="font-mono mt-1">
                  {subTarget.activePlanName} · {(subTarget.apiLimitMonthly || 0).toLocaleString()} API · {(subTarget.authLimitMonthly || 0).toLocaleString()} Auth · {(subTarget.enrollmentLimitMonthly || 0).toLocaleString()} Enroll
                </div>
              </div>
              <div>
                <div className="font-semibold text-blue-600">Target Configuration ({subTiming === 'immediate' ? 'Applies Immediately' : 'Applies at Next Renewal'})</div>
                <div className="font-mono mt-1">
                  {selectedModalPlan?.name || 'Custom'} · {Number(subApiLimit).toLocaleString()} API · {Number(subAuthLimit).toLocaleString()} Auth · {Number(subEnrollLimit).toLocaleString()} Enroll
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">Action Type</label>
                <select value={subAction} onChange={(e) => setSubAction(e.target.value as any)} className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600">
                  <option value="change">Change Plan</option>
                  <option value="upgrade">Upgrade Plan</option>
                  <option value="downgrade">Downgrade Plan</option>
                  <option value="extend">Extend Subscription</option>
                  <option value="custom_assign">Assign Custom Tier</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Target Plan Preset *</label>
                <select
                  value={subPlanId}
                  onChange={(e) => applyPlanPresetToSubForm(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (${(p.priceCents / 100).toFixed(0)} · {p.billingCycle})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Propagation Timing</label>
                <select value={subTiming} onChange={(e) => setSubTiming(e.target.value as any)} className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600">
                  <option value="immediate">Apply Immediately</option>
                  <option value="next_renewal">Apply at Next Renewal</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">Start Date</label>
                <input type="date" value={subStartsAt} onChange={(e) => setSubStartsAt(e.target.value)} className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Expiry Date (Blank = Cycle/Lifetime)</label>
                <input type="date" value={subExpiresAt} onChange={(e) => setSubExpiresAt(e.target.value)} className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Or Extend Days (+)</label>
                <input type="number" min="1" value={subExtendDays} onChange={(e) => setSubExtendDays(e.target.value)} placeholder="e.g. 30" className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Custom Price USD (Optional)</label>
                <input type="number" step="0.01" min="0" value={subCustomPriceUsd} onChange={(e) => setSubCustomPriceUsd(e.target.value)} placeholder="Plan default" className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">API Limit</label>
                <input type="number" min="1" value={subApiLimit} onChange={(e) => setSubApiLimit(e.target.value)} className="w-full px-2.5 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Auth Limit</label>
                <input type="number" min="1" value={subAuthLimit} onChange={(e) => setSubAuthLimit(e.target.value)} className="w-full px-2.5 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Enroll Limit</label>
                <input type="number" min="1" value={subEnrollLimit} onChange={(e) => setSubEnrollLimit(e.target.value)} className="w-full px-2.5 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Device Limit</label>
                <input type="number" min="1" value={subDeviceLimit} onChange={(e) => setSubDeviceLimit(e.target.value)} className="w-full px-2.5 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">App Limit</label>
                <input type="number" min="1" value={subAppLimit} onChange={(e) => setSubAppLimit(e.target.value)} className="w-full px-2.5 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Transfers</label>
                <input type="number" min="0" value={subTransferLimit} onChange={(e) => setSubTransferLimit(e.target.value)} className="w-full px-2.5 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-slate-500">Allowed Platforms</div>
              <div className="flex flex-wrap gap-3">
                {PLATFORMS.map((pl) => (
                  <label key={pl} className="inline-flex items-center gap-1.5 capitalize">
                    <input
                      type="checkbox"
                      checked={subPlatforms.includes(pl)}
                      onChange={() =>
                        setSubPlatforms((prev) =>
                          prev.includes(pl) ? (prev.length > 1 ? prev.filter((x) => x !== pl) : prev) : [...prev, pl]
                        )
                      }
                    />
                    {pl}
                  </label>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-5 pt-1">
              <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={subGps} onChange={(e) => setSubGps(e.target.checked)} /> GPS Access</label>
              <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={subLiveness} onChange={(e) => setSubLiveness(e.target.checked)} /> Liveness Access</label>
              <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={subDuplicate} onChange={(e) => setSubDuplicate(e.target.checked)} /> 1:N Duplicate Detection</label>
              <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={subVoice} onChange={(e) => setSubVoice(e.target.checked)} /> Voice Guidance</label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">Admin Notes</label>
                <input value={subAdminNotes} onChange={(e) => setSubAdminNotes(e.target.value)} placeholder="Enterprise agreement / offline invoice notes" className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Audit Reason</label>
                <input value={subReason} onChange={(e) => setSubReason(e.target.value)} placeholder="Why this subscription change is performed" className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSubTarget(null)} className="px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50">Cancel</button>
              <button type="submit" disabled={subSaving} className="px-4 py-2 font-semibold bg-blue-600 text-white rounded-lg">
                {subSaving ? 'Applying...' : 'Confirm Subscription Update'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Account Status Action Modal (Activate / Suspend / Block / Unblock) */}
      {statusModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleConfirmStatus}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-2xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-bold capitalize flex items-center gap-2">
                {statusModal.action === 'block' || statusModal.action === 'suspend' ? (
                  <ShieldBan className="w-4 h-4 text-red-600" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                )}
                {statusModal.action} Account — {statusModal.company.name}
              </h3>
              <button type="button" onClick={() => setStatusModal(null)}><X className="w-4 h-4" /></button>
            </div>

            {statusModal.action === 'block' && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800">
                Blocking this account immediately revokes all active API keys, suspends the license, clears offline tokens, and locks portal access.
              </div>
            )}
            {statusModal.action === 'suspend' && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                Suspending pauses SDK calls and workspace configurations while keeping Billing & Support accessible to the client.
              </div>
            )}
            {(statusModal.action === 'activate' || statusModal.action === 'unblock') && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-600">
                Reactivation checks subscription expiration and bound applications first. Expired plans remain expired until renewed.
              </div>
            )}

            <div>
              <label className="block text-slate-500 mb-1">
                Reason {(statusModal.action === 'suspend' || statusModal.action === 'block') ? '*' : '(Optional)'}
              </label>
              <textarea
                required={statusModal.action === 'suspend' || statusModal.action === 'block'}
                rows={3}
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder="Enter audit reason for this status change..."
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setStatusModal(null)} className="px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50">Cancel</button>
              <button
                type="submit"
                disabled={statusSaving}
                className={`px-4 py-2 font-semibold text-white rounded-lg ${
                  statusModal.action === 'block'
                    ? 'bg-red-600'
                    : statusModal.action === 'suspend'
                      ? 'bg-amber-600'
                      : 'bg-emerald-600'
                }`}
              >
                {statusSaving ? 'Updating...' : `Confirm ${statusModal.action}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Safe Delete Confirmation Modal */}
      {deleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleConfirmSafeDelete}
            className="w-full max-w-lg bg-white border border-red-300 rounded-xl shadow-2xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-bold text-red-600 flex items-center gap-2">
                <Trash2 className="w-4 h-4" /> Safe Delete Client / Company
              </h3>
              <button type="button" onClick={() => setDeleteModal(null)}><X className="w-4 h-4" /></button>
            </div>

            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <strong>Safe Compliance Deletion:</strong> Enforces permanent deactivation of the company, revokes all API keys & licenses, disables bound applications, and erases encrypted biometric templates, while preserving payment receipts, subscription ledgers, verification summaries, and audit logs.
              </div>
            </div>

            {deleteModal.preview ? (
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 font-mono space-y-1">
                <div>Company: {deleteModal.preview.companyName} ({deleteModal.preview.companyCode})</div>
                <div>Client: {deleteModal.preview.clientName} ({deleteModal.preview.clientCode})</div>
                <div>Subscription: {deleteModal.preview.activeSubscription}</div>
                <div>License: {deleteModal.preview.activeLicense}</div>
                <div>Bound App: {deleteModal.preview.applicationName}</div>
                <div className="pt-1 text-slate-500">
                  Will erase {deleteModal.preview.faceTemplatesCount} templates · revoke {deleteModal.preview.activeApiKeysCount} active keys · preserve {deleteModal.preview.paymentRecordsCount} payments & {deleteModal.preview.verificationRecordsCount} verifications
                </div>
              </div>
            ) : (
              <div className="text-slate-500">Loading impact preview...</div>
            )}

            <div>
              <label className="block text-slate-500 mb-1">Mandatory Deletion Reason *</label>
              <input required value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="Client requested account closure / policy violation" className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Type <span className="font-mono font-bold">DELETE</span> or <span className="font-mono font-bold">{deleteModal.company.name}</span> to confirm *</label>
              <input required value={deleteConfirmText} onChange={(e) => setDeleteConfirmText(e.target.value)} placeholder="DELETE" className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600" />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteModal(null)} className="px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50">Cancel</button>
              <button type="submit" disabled={deleteSaving} className="px-4 py-2 font-semibold bg-red-600 text-white rounded-lg">
                {deleteSaving ? 'Deleting Safely...' : 'Confirm Safe Delete'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
