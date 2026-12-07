import React, { useState } from 'react';
import {
  Plus,
  Edit3,
  Copy,
  Archive,
  RotateCcw,
  Trash2,
  Eye,
  X,
  AlertTriangle,
  Power,
  Check,
} from 'lucide-react';

interface PlanManagementProps {
  plans: any[];
  planHistory: any[];
  apiFetch: <T = unknown>(path: string, options?: RequestInit) => Promise<T>;
  loadAdminData: () => Promise<void>;
  setErrorMsg: (msg: string) => void;
  setSuccessMsg: (msg: string) => void;
}

const ALL_PLATFORMS = ['web', 'android', 'ios', 'flutter', 'react-native'];

export function PlanManagementModule({
  plans,
  planHistory,
  apiFetch,
  loadAdminData,
  setErrorMsg,
  setSuccessMsg,
}: PlanManagementProps) {
  // Create Plan Form State
  const [name, setName] = useState('');
  const [planCode, setPlanCode] = useState('');
  const [planCategory, setPlanCategory] = useState('commercial');
  const [description, setDescription] = useState('');
  const [billingCycle, setBillingCycle] = useState('monthly');
  const [priceUsd, setPriceUsd] = useState('99');
  const [currency, setCurrency] = useState('USD');
  const [apiLimitMonthly, setApiLimitMonthly] = useState('50000');
  const [authLimitMonthly, setAuthLimitMonthly] = useState('15000');
  const [enrollmentLimitMonthly, setEnrollmentLimitMonthly] = useState('5000');
  const [deviceLimit, setDeviceLimit] = useState('500');
  const [appLimit, setAppLimit] = useState('1');
  const [transferLimit, setTransferLimit] = useState('5');
  const [allowedPlatforms, setAllowedPlatforms] = useState<string[]>([...ALL_PLATFORMS]);
  const [gpsEnabled, setGpsEnabled] = useState(true);
  const [livenessEnabled, setLivenessEnabled] = useState(true);
  const [duplicateDetectionEnabled, setDuplicateDetectionEnabled] = useState(true);
  const [voiceInstructionsEnabled, setVoiceInstructionsEnabled] = useState(true);
  const [supportLevel, setSupportLevel] = useState('priority');
  const [creating, setCreating] = useState(false);

  // Filter
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive' | 'archived'>('all');

  // Inspect / Details Modal
  const [detailPlan, setDetailPlan] = useState<any | null>(null);

  // Edit Plan Modal
  const [editTarget, setEditTarget] = useState<any | null>(null);
  const [editAffected, setEditAffected] = useState<any | null>(null);
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editCategory, setEditCategory] = useState('commercial');
  const [editDesc, setEditDesc] = useState('');
  const [editCycle, setEditCycle] = useState('monthly');
  const [editPriceUsd, setEditPriceUsd] = useState('0');
  const [editCurrency, setEditCurrency] = useState('USD');
  const [editApiLimit, setEditApiLimit] = useState('10000');
  const [editAuthLimit, setEditAuthLimit] = useState('2500');
  const [editEnrollLimit, setEditEnrollLimit] = useState('1000');
  const [editDeviceLimit, setEditDeviceLimit] = useState('50');
  const [editAppLimit, setEditAppLimit] = useState('1');
  const [editTransferLimit, setEditTransferLimit] = useState('5');
  const [editPlatforms, setEditPlatforms] = useState<string[]>([]);
  const [editGps, setEditGps] = useState(true);
  const [editLiveness, setEditLiveness] = useState(true);
  const [editDup, setEditDup] = useState(true);
  const [editVoice, setEditVoice] = useState(true);
  const [editSupport, setEditSupport] = useState('standard');
  const [editApplyScope, setEditApplyScope] = useState<'new_only' | 'next_renewal' | 'immediate'>('new_only');
  const [editReason, setEditReason] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  // Safe Delete Modal
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleteConflict, setDeleteConflict] = useState<{
    activeSubscribers: number;
    historicalSubscribers: number;
    paymentRecords: number;
    error: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const togglePlatform = (list: string[], setter: (v: string[]) => void, platform: string) => {
    setter(list.includes(platform) ? list.filter((p) => p !== platform) : [...list, platform]);
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!name.trim()) return;
    if (allowedPlatforms.length === 0) {
      setErrorMsg('Select at least one allowed platform.');
      return;
    }
    setCreating(true);
    try {
      await apiFetch('/api/admin/plans', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          planCode: planCode.trim() || undefined,
          planCategory,
          description: description.trim() || `${billingCycle} plan for FaceAuth SDK`,
          billingCycle,
          priceCents: Math.max(0, Math.round(Number(priceUsd || 0) * 100)),
          currency: currency.trim() || 'USD',
          apiLimitMonthly: Number(apiLimitMonthly),
          authLimitMonthly: Number(authLimitMonthly),
          enrollmentLimitMonthly: Number(enrollmentLimitMonthly),
          deviceLimit: Number(deviceLimit),
          appLimit: Number(appLimit),
          transferLimit: Number(transferLimit),
          allowedPlatforms,
          gpsEnabled,
          livenessEnabled,
          duplicateDetectionEnabled,
          voiceInstructionsEnabled,
          supportLevel,
        }),
      });
      setName('');
      setPlanCode('');
      setDescription('');
      setSuccessMsg('Subscription plan created and saved.');
      await loadAdminData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create plan');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = async (plan: any) => {
    setErrorMsg('');
    setEditTarget(plan);
    setEditAffected(null);
    setEditName(plan.name || '');
    setEditCode(plan.planCode || '');
    setEditCategory(plan.planCategory || 'commercial');
    setEditDesc(plan.description || '');
    setEditCycle(plan.billingCycle || 'monthly');
    setEditPriceUsd(((plan.priceCents || 0) / 100).toFixed(2));
    setEditCurrency(plan.currency || 'USD');
    setEditApiLimit(String(plan.apiLimitMonthly || 10000));
    setEditAuthLimit(String(plan.authLimitMonthly || 2500));
    setEditEnrollLimit(String(plan.enrollmentLimitMonthly || 1000));
    setEditDeviceLimit(String(plan.deviceLimit || 50));
    setEditAppLimit(String(plan.appLimit || 1));
    setEditTransferLimit(String(plan.transferLimit ?? 5));
    setEditPlatforms(Array.isArray(plan.allowedPlatforms) ? [...plan.allowedPlatforms] : [...ALL_PLATFORMS]);
    setEditGps(plan.gpsEnabled !== false);
    setEditLiveness(plan.livenessEnabled !== false);
    setEditDup(plan.duplicateDetectionEnabled !== false);
    setEditVoice(plan.voiceInstructionsEnabled !== false);
    setEditSupport(plan.supportLevel || 'standard');
    setEditApplyScope('new_only');
    setEditReason('');
    try {
      const affectedRes = await apiFetch<any>(`/api/admin/plans/${plan.id}/affected`);
      setEditAffected(affectedRes);
    } catch {
      // non-fatal preview fetch
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    if (editPlatforms.length === 0) {
      setErrorMsg('Select at least one allowed platform.');
      return;
    }
    setEditSaving(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<any>(`/api/admin/plans/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName.trim(),
          planCode: editCode.trim(),
          planCategory: editCategory,
          description: editDesc.trim(),
          billingCycle: editCycle,
          priceCents: Math.max(0, Math.round(Number(editPriceUsd || 0) * 100)),
          currency: editCurrency.trim() || 'USD',
          apiLimitMonthly: Number(editApiLimit),
          authLimitMonthly: Number(editAuthLimit),
          enrollmentLimitMonthly: Number(editEnrollLimit),
          deviceLimit: Number(editDeviceLimit),
          appLimit: Number(editAppLimit),
          transferLimit: Number(editTransferLimit),
          allowedPlatforms: editPlatforms,
          gpsEnabled: editGps,
          livenessEnabled: editLiveness,
          duplicateDetectionEnabled: editDup,
          voiceInstructionsEnabled: editVoice,
          supportLevel: editSupport,
          applyScope: editApplyScope,
          reason: editReason.trim() || `Updated by Owner (${editApplyScope})`,
        }),
      });
      setEditTarget(null);
      setSuccessMsg(
        res.affectedCompaniesCount > 0
          ? `Plan updated (${editApplyScope}, ${res.affectedCompaniesCount} subscriber(s) updated).`
          : 'Plan updated cleanly.'
      );
      await loadAdminData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update plan');
    } finally {
      setEditSaving(false);
    }
  };

  const handleDuplicate = async (plan: any) => {
    setErrorMsg('');
    try {
      await apiFetch(`/api/admin/plans/${plan.id}/duplicate`, { method: 'POST' });
      setSuccessMsg(`Duplicated '${plan.name}' as an inactive draft.`);
      await loadAdminData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to duplicate plan');
    }
  };

  const handleStatusChange = async (plan: any, status: 'active' | 'inactive' | 'archived') => {
    setErrorMsg('');
    try {
      await apiFetch(`/api/admin/plans/${plan.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, reason: `Plan marked ${status} by Owner` }),
      });
      setDeleteTarget(null);
      setDeleteConflict(null);
      setSuccessMsg(`Plan '${plan.name}' status set to ${status.toUpperCase()}.`);
      await loadAdminData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to change plan status');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setErrorMsg('');
    setDeleteConflict(null);
    try {
      await apiFetch(`/api/admin/plans/${deleteTarget.id}`, { method: 'DELETE' });
      setSuccessMsg(`Plan '${deleteTarget.name}' permanently deleted.`);
      setDeleteTarget(null);
      await loadAdminData();
    } catch (err: any) {
      const msg = err instanceof Error ? err.message : 'Failed to delete plan';
      // Check if 409 conflict occurred; fetch affected numbers to show clean conflict guidance
      try {
        const affected = await apiFetch<any>(`/api/admin/plans/${deleteTarget.id}/affected`);
        if (affected.historicalSubscribersCount > 0 || affected.paymentRecordsCount > 0) {
          setDeleteConflict({
            activeSubscribers: affected.activeSubscribersCount || 0,
            historicalSubscribers: affected.historicalSubscribersCount || 0,
            paymentRecords: affected.paymentRecordsCount || 0,
            error: msg,
          });
          return;
        }
      } catch {
        // fallback
      }
      setErrorMsg(msg);
    } finally {
      setDeleting(false);
    }
  };

  const filteredPlans = plans.filter((p) => {
    const st = p.status || (p.isActive ? 'active' : 'inactive');
    if (statusFilter === 'all') return true;
    return st === statusFilter;
  });

  return (
    <div className="space-y-6">
      {/* Create Plan Form */}
      <form
        onSubmit={handleCreatePlan}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Create Subscription Plan</h2>
            <p className="text-xs text-slate-500">
              Configure pricing, billing cycle, monthly API/Auth/Enrollment quotas, allowed platforms, and SDK feature entitlements.
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-500">1 Active Bound App Rule Default</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-slate-500 mb-1">Plan Name *</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Growth Commercial"
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Plan Code (Optional)</label>
            <input
              value={planCode}
              onChange={(e) => setPlanCode(e.target.value.toUpperCase())}
              placeholder="Auto-generated if blank"
              className="w-full px-3 py-2 font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Category</label>
            <select
              value={planCategory}
              onChange={(e) => setPlanCategory(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            >
              <option value="free">Free / Sandbox</option>
              <option value="commercial">Commercial</option>
              <option value="enterprise">Enterprise</option>
              <option value="custom">Custom Contract</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Billing Cycle *</label>
            <select
              value={billingCycle}
              onChange={(e) => setBillingCycle(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            >
              <option value="free">Free</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="half_yearly">Half-Yearly</option>
              <option value="yearly">Yearly</option>
              <option value="lifetime">Lifetime</option>
              <option value="enterprise">Custom Enterprise</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-6 gap-3 text-xs">
          <div>
            <label className="block text-slate-500 mb-1">Price ({currency})</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={priceUsd}
              onChange={(e) => setPriceUsd(e.target.value)}
              className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Monthly API Limit</label>
            <input
              type="number"
              min="100"
              value={apiLimitMonthly}
              onChange={(e) => setApiLimitMonthly(e.target.value)}
              className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Monthly Auth Limit</label>
            <input
              type="number"
              min="50"
              value={authLimitMonthly}
              onChange={(e) => setAuthLimitMonthly(e.target.value)}
              className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Enrollments / Mo</label>
            <input
              type="number"
              min="10"
              value={enrollmentLimitMonthly}
              onChange={(e) => setEnrollmentLimitMonthly(e.target.value)}
              className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Device Limit</label>
            <input
              type="number"
              min="1"
              value={deviceLimit}
              onChange={(e) => setDeviceLimit(e.target.value)}
              className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Transfers · App Cap</label>
            <div className="flex gap-1.5">
              <input
                type="number"
                min="0"
                value={transferLimit}
                onChange={(e) => setTransferLimit(e.target.value)}
                title="Transfers Allowed"
                className="w-1/2 px-2 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
              <input
                type="number"
                min="1"
                value={appLimit}
                onChange={(e) => setAppLimit(e.target.value)}
                title="Active App Limit"
                className="w-1/2 px-2 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="md:col-span-2">
            <label className="block text-slate-500 mb-1">Plan Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Commercial plan features summary shown during checkout & registration"
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Support Tier & Currency</label>
            <div className="flex gap-2">
              <select
                value={supportLevel}
                onChange={(e) => setSupportLevel(e.target.value)}
                className="flex-1 px-2.5 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              >
                <option value="community">Community</option>
                <option value="standard">Standard Email</option>
                <option value="priority">Priority SLA</option>
                <option value="dedicated">Dedicated 24/7</option>
              </select>
              <input
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                maxLength={5}
                className="w-20 px-2.5 py-2 font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-slate-500 font-medium">Platforms:</span>
            {ALL_PLATFORMS.map((plat) => (
              <label key={plat} className="inline-flex items-center gap-1.5 capitalize">
                <input
                  type="checkbox"
                  checked={allowedPlatforms.includes(plat)}
                  onChange={() => togglePlatform(allowedPlatforms, setAllowedPlatforms, plat)}
                />
                {plat.replace('-', ' ')}
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={gpsEnabled} onChange={(e) => setGpsEnabled(e.target.checked)} />
              GPS Access
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={livenessEnabled} onChange={(e) => setLivenessEnabled(e.target.checked)} />
              Liveness
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={duplicateDetectionEnabled}
                onChange={(e) => setDuplicateDetectionEnabled(e.target.checked)}
              />
              1:N Duplicate Check
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={voiceInstructionsEnabled}
                onChange={(e) => setVoiceInstructionsEnabled(e.target.checked)}
              />
              Voice Guidance
            </label>
          </div>
        </div>

        <button
          disabled={creating}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5" />
          {creating ? 'Saving Plan...' : 'Create Commercial Plan'}
        </button>
      </form>

      {/* Plans Directory */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Subscription Plans ({filteredPlans.length})</h2>
            <p className="text-xs text-slate-500">
              Manage active, inactive, and archived tiers. Historical subscribers stay protected via safe deletion guards.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
            {(['all', 'active', 'inactive', 'archived'] as const).map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 rounded-md capitalize font-medium ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-3 pr-4">Code & Plan Name</th>
                <th className="py-3 pr-4">Cycle & Price</th>
                <th className="py-3 pr-4">Monthly Quotas & Caps</th>
                <th className="py-3 pr-4">Features</th>
                <th className="py-3 pr-4">Subscribers</th>
                <th className="py-3 pr-4">Status</th>
                <th className="py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPlans.map((p) => {
                const st = p.status || (p.isActive ? 'active' : 'inactive');
                return (
                  <tr key={p.id}>
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-slate-900">{p.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {p.planCode || `PLN-${p.id}`} · {p.planCategory || 'commercial'}
                      </div>
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums">
                      <div className="font-semibold">
                        ${((p.priceCents || 0) / 100).toFixed(2)} {p.currency}
                      </div>
                      <div className="text-[11px] text-slate-500 capitalize">{p.billingCycle.replace('_', ' ')}</div>
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums text-[11px]">
                      <div>
                        {(p.apiLimitMonthly || 0).toLocaleString()} API · {(p.authLimitMonthly || 0).toLocaleString()} Auth
                      </div>
                      <div className="text-slate-500">
                        {(p.enrollmentLimitMonthly || 0).toLocaleString()} Enroll · {p.deviceLimit} dev · {p.appLimit} app ·{' '}
                        {p.transferLimit ?? 5} tx
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-[11px] text-slate-600 hover:text-slate-900">
                      <div>
                        {p.gpsEnabled ? 'GPS' : 'No-GPS'} · {p.livenessEnabled ? 'Liveness' : 'No-Live'}
                      </div>
                      <div>
                        {p.duplicateDetectionEnabled !== false ? '1:N Dup' : 'No-Dup'} ·{' '}
                        {p.voiceInstructionsEnabled !== false ? 'Voice' : 'Silent'}
                      </div>
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums">
                      <div className="font-semibold">{p.activeSubscribersCount ?? 0} active</div>
                      <div className="text-[11px] text-slate-500">{p.totalSubscribersCount ?? 0} total</div>
                    </td>
                    <td
                      className={`py-3 pr-4 font-mono uppercase font-semibold ${
                        st === 'active' ? 'text-emerald-600' : st === 'archived' ? 'text-slate-400' : 'text-amber-600'
                      }`}
                    >
                      {st}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap space-x-2">
                      <button
                        onClick={() => setDetailPlan(p)}
                        className="inline-flex items-center gap-1 text-slate-600 hover:underline"
                        title="View Details"
                      >
                        <Eye className="w-3.5 h-3.5" /> View
                      </button>
                      <button
                        onClick={() => openEditModal(p)}
                        className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button
                        onClick={() => handleDuplicate(p)}
                        className="inline-flex items-center gap-1 text-slate-600 hover:underline"
                      >
                        <Copy className="w-3.5 h-3.5" /> Clone
                      </button>
                      {st !== 'active' ? (
                        <button
                          onClick={() => handleStatusChange(p, 'active')}
                          className="inline-flex items-center gap-1 text-emerald-600 hover:underline"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> {st === 'archived' ? 'Restore' : 'Activate'}
                        </button>
                      ) : (
                        <button
                          onClick={() => handleStatusChange(p, 'inactive')}
                          className="inline-flex items-center gap-1 text-amber-600 hover:underline"
                        >
                          <Power className="w-3.5 h-3.5" /> Deactivate
                        </button>
                      )}
                      {st !== 'archived' && (
                        <button
                          onClick={() => handleStatusChange(p, 'archived')}
                          className="inline-flex items-center gap-1 text-slate-500 hover:underline"
                        >
                          <Archive className="w-3.5 h-3.5" /> Archive
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setDeleteTarget(p);
                          setDeleteConflict(null);
                        }}
                        className="inline-flex items-center gap-1 text-red-600 hover:underline"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Plan Change History */}
      {planHistory.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <h3 className="text-sm font-semibold">Recent Plan Change History</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="border-b border-slate-200 text-slate-500 font-sans">
                <tr>
                  <th className="py-2 pr-4">Plan</th>
                  <th className="py-2 pr-4">Action</th>
                  <th className="py-2 pr-4">Scope</th>
                  <th className="py-2 pr-4">Admin & Reason</th>
                  <th className="py-2">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {planHistory.slice(0, 20).map((h) => (
                  <tr key={h.id}>
                    <td className="py-2 pr-4 font-sans font-semibold">{h.planName}</td>
                    <td className="py-2 pr-4 uppercase">{h.actionType}</td>
                    <td className="py-2 pr-4">{h.applyScope}</td>
                    <td className="py-2 pr-4 font-sans text-slate-600 hover:text-slate-900">
                      {h.adminEmail} · {h.reason}
                    </td>
                    <td className="py-2 text-slate-500">{new Date(h.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Plan Details Modal */}
      {detailPlan && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold">{detailPlan.name}</h3>
                <div className="font-mono text-[11px] text-slate-500">
                  {detailPlan.planCode} · {detailPlan.planCategory} · {detailPlan.billingCycle}
                </div>
              </div>
              <button onClick={() => setDetailPlan(null)} className="p-1 text-slate-500 hover:text-slate-900">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600 hover:text-slate-900">{detailPlan.description || 'No description provided.'}</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 font-mono tabular-nums">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-sans text-slate-500">Price</div>
                <div className="font-bold">
                  ${((detailPlan.priceCents || 0) / 100).toFixed(2)} {detailPlan.currency}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-sans text-slate-500">Monthly API / Auth</div>
                <div className="font-bold">
                  {(detailPlan.apiLimitMonthly || 0).toLocaleString()} / {(detailPlan.authLimitMonthly || 0).toLocaleString()}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-sans text-slate-500">Enrollments / Devices</div>
                <div className="font-bold">
                  {(detailPlan.enrollmentLimitMonthly || 0).toLocaleString()} / {detailPlan.deviceLimit}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-sans text-slate-500">Active Apps / Transfers</div>
                <div className="font-bold">
                  {detailPlan.appLimit} / {detailPlan.transferLimit ?? 5}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-sans text-slate-500">Platforms</div>
                <div className="font-bold">{(detailPlan.allowedPlatforms || []).join(', ')}</div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-sans text-slate-500">Subscribers</div>
                <div className="font-bold">
                  {detailPlan.activeSubscribersCount ?? 0} active / {detailPlan.totalSubscribersCount ?? 0} total
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <div className="font-semibold">Recent Changes for This Plan</div>
              {planHistory.filter((h) => h.planId === detailPlan.id).length === 0 ? (
                <div className="text-slate-500">No recorded updates yet.</div>
              ) : (
                <div className="space-y-1.5">
                  {planHistory
                    .filter((h) => h.planId === detailPlan.id)
                    .slice(0, 8)
                    .map((h) => (
                      <div
                        key={h.id}
                        className="p-2.5 rounded-lg border border-slate-200 flex items-center justify-between"
                      >
                        <div>
                          <span className="font-mono uppercase font-semibold">{h.actionType}</span> · {h.reason}
                        </div>
                        <span className="font-mono text-slate-500">{new Date(h.createdAt).toLocaleDateString()}</span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Plan Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold">Edit Subscription Plan — {editTarget.name}</h3>
                <div className="text-slate-500">
                  {editAffected
                    ? `${editAffected.activeSubscribersCount} active subscriber(s) currently use this plan`
                    : 'Loading subscriber impact...'}
                </div>
              </div>
              <button type="button" onClick={() => setEditTarget(null)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">Plan Name *</label>
                <input
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Plan Code</label>
                <input
                  value={editCode}
                  onChange={(e) => setEditCode(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Category</label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                >
                  <option value="free">Free</option>
                  <option value="commercial">Commercial</option>
                  <option value="enterprise">Enterprise</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">Billing Cycle</label>
                <select
                  value={editCycle}
                  onChange={(e) => setEditCycle(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                >
                  <option value="free">Free</option>
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="half_yearly">Half-Yearly</option>
                  <option value="yearly">Yearly</option>
                  <option value="lifetime">Lifetime</option>
                  <option value="enterprise">Custom Enterprise</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Price ({editCurrency})</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editPriceUsd}
                  onChange={(e) => setEditPriceUsd(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Support Level</label>
                <select
                  value={editSupport}
                  onChange={(e) => setEditSupport(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                >
                  <option value="community">Community</option>
                  <option value="standard">Standard</option>
                  <option value="priority">Priority SLA</option>
                  <option value="dedicated">Dedicated</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Currency</label>
                <input
                  value={editCurrency}
                  onChange={(e) => setEditCurrency(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
              <div>
                <label className="block text-slate-500 mb-1">API / Mo</label>
                <input
                  type="number"
                  min="100"
                  value={editApiLimit}
                  onChange={(e) => setEditApiLimit(e.target.value)}
                  className="w-full px-2.5 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Auth / Mo</label>
                <input
                  type="number"
                  min="50"
                  value={editAuthLimit}
                  onChange={(e) => setEditAuthLimit(e.target.value)}
                  className="w-full px-2.5 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Enroll / Mo</label>
                <input
                  type="number"
                  min="10"
                  value={editEnrollLimit}
                  onChange={(e) => setEditEnrollLimit(e.target.value)}
                  className="w-full px-2.5 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Devices</label>
                <input
                  type="number"
                  min="1"
                  value={editDeviceLimit}
                  onChange={(e) => setEditDeviceLimit(e.target.value)}
                  className="w-full px-2.5 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Apps</label>
                <input
                  type="number"
                  min="1"
                  value={editAppLimit}
                  onChange={(e) => setEditAppLimit(e.target.value)}
                  className="w-full px-2.5 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Transfers</label>
                <input
                  type="number"
                  min="0"
                  value={editTransferLimit}
                  onChange={(e) => setEditTransferLimit(e.target.value)}
                  className="w-full px-2.5 py-2 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Description</label>
              <input
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="flex flex-wrap gap-4">
              {ALL_PLATFORMS.map((plat) => (
                <label key={plat} className="inline-flex items-center gap-1.5 capitalize">
                  <input
                    type="checkbox"
                    checked={editPlatforms.includes(plat)}
                    onChange={() => togglePlatform(editPlatforms, setEditPlatforms, plat)}
                  />
                  {plat.replace('-', ' ')}
                </label>
              ))}
            </div>

            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={editGps} onChange={(e) => setEditGps(e.target.checked)} />
                GPS Enabled
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={editLiveness} onChange={(e) => setEditLiveness(e.target.checked)} />
                Liveness Enabled
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={editDup} onChange={(e) => setEditDup(e.target.checked)} />
                Duplicate Check Enabled
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={editVoice} onChange={(e) => setEditVoice(e.target.checked)} />
                Voice Guidance Enabled
              </label>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="font-semibold">Propagation Policy for Existing Subscribers</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    {
                      id: 'new_only',
                      title: 'New Subscribers Only',
                      sub: 'Existing subscribers keep current entitlements',
                    },
                    {
                      id: 'next_renewal',
                      title: 'Apply at Next Renewal',
                      sub: 'Schedules plan transition on expiry',
                    },
                    {
                      id: 'immediate',
                      title: 'Apply Immediately',
                      sub: 'Updates all active subscriber licenses now',
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    type="button"
                    key={opt.id}
                    onClick={() => setEditApplyScope(opt.id)}
                    className={`p-2.5 text-left rounded-lg border ${
                      editApplyScope === opt.id
                        ? 'border-blue-600 bg-blue-50/70'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="font-semibold">{opt.title}</div>
                    <div className="text-[11px] text-slate-500">{opt.sub}</div>
                  </button>
                ))}
              </div>
              <input
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="Reason for plan modification (logged in Plan Change History)"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                {editSaving ? 'Applying...' : 'Save Plan Updates'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Safe Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold">Delete Plan — {deleteTarget.name}</h3>
                <p className="text-slate-600 hover:text-slate-900 mt-1">
                  Permanent deletion is only allowed if no active subscriptions, historical subscriptions, or payments reference this plan.
                </p>
              </div>
            </div>

            {deleteConflict && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 space-y-2 text-amber-800">
                <div className="font-semibold">Safe Delete Guard Prevented Deletion</div>
                <div>{deleteConflict.error}</div>
                <div className="font-mono text-[11px]">
                  Active: {deleteConflict.activeSubscribers} · Historical: {deleteConflict.historicalSubscribers} · Payments:{' '}
                  {deleteConflict.paymentRecords}
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => handleStatusChange(deleteTarget, 'inactive')}
                    className="px-3 py-1.5 font-semibold bg-amber-600 text-white rounded-lg"
                  >
                    Deactivate Plan Instead
                  </button>
                  <button
                    onClick={() => handleStatusChange(deleteTarget, 'archived')}
                    className="px-3 py-1.5 font-semibold border border-amber-600 rounded-lg"
                  >
                    Archive Plan Instead
                  </button>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteConflict(null);
                }}
                className="px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Close
              </button>
              {!deleteConflict && (
                <button
                  onClick={handleConfirmDelete}
                  disabled={deleting}
                  className="px-4 py-2 font-semibold bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50"
                >
                  {deleting ? 'Checking & Deleting...' : 'Permanently Delete'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
