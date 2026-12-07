import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface DemoRecord {
  id: number;
  recordCode: string;
  embeddingDim: number;
  hasNeuralDescriptor: boolean;
  templateStored: boolean;
  status: 'active' | 'deleted';
  qualityScore: number;
  livenessScore: number;
  livenessPassed: boolean;
  challengesCompleted: string[];
  voiceLanguage: string;
  consentAccepted: boolean;
  consentVersion: string;
  blockedAttemptCount: number;
  lastBlockedAt: string | null;
  ipAddress: string;
  userAgent: string;
  verifiedAt: string;
  deletedAt: string | null;
  deletedByUid: string | null;
  deletedByEmail: string | null;
  deletionReason: string | null;
}

interface DemoSummary {
  totalDemoAttempts: number;
  activeDemoRecords: number;
  deletedDemoRecords: number;
  blockedRepeatAttempts: number;
  todayDemoVerifications: number;
  failedDemoAttempts: number;
}

export function DemoVerificationModule({
  onStatsChanged,
}: {
  onStatsChanged?: () => void;
}) {
  const { apiFetch, firebaseUser } = useAuth();
  const [records, setRecords] = useState<DemoRecord[]>([]);
  const [summary, setSummary] = useState<DemoSummary | null>(null);
  const [recentAttempts, setRecentAttempts] = useState<any[]>([]);
  const [deletionLogs, setDeletionLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Filters & Pagination
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'deleted'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Detail modal
  const [detailData, setDetailData] = useState<{
    record: DemoRecord;
    attempts: any[];
    deletionLogs: any[];
  } | null>(null);

  // Mandatory reason delete modal
  const [deleteTarget, setDeleteTarget] = useState<DemoRecord | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '20',
        status: statusFilter,
      });
      if (search.trim()) qs.set('search', search.trim());
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);

      const data = await apiFetch<any>(`/api/admin/demo-verifications?${qs.toString()}`);
      setRecords(data.records || []);
      setSummary(data.summary || null);
      setRecentAttempts(data.recentAttempts || []);
      setDeletionLogs(data.deletionLogs || []);
      setTotalPages(data.pagination?.totalPages || 1);
      setTotalCount(data.pagination?.total || 0);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load demo verification registry');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, dateFrom, dateTo, page, search, statusFilter]);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  const openDetail = async (id: number) => {
    setErrorMsg('');
    try {
      const data = await apiFetch<any>(`/api/admin/demo-verifications/${id}`);
      setDetailData(data);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to inspect record details');
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    setErrorMsg('');
    try {
      const qs = new URLSearchParams({ format, status: statusFilter });
      if (search.trim()) qs.set('search', search.trim());
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);

      const token = firebaseUser ? await firebaseUser.getIdToken() : '';
      const res = await fetch(`/api/admin/demo-verifications/export?${qs.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Export request failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `incorrupt-demo-verifications.${format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export demo records');
    }
  };

  const executeDeletion = async () => {
    if (!deleteTarget) return;
    if (!deleteConfirmed) {
      setErrorMsg('Please tick the explicit confirmation checkbox before erasing the biometric template.');
      return;
    }
    if (deleteReason.trim().length < 5) {
      setErrorMsg('Please provide a clear deletion reason (at least 5 characters).');
      return;
    }

    setDeleting(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<any>(`/api/admin/demo-verifications/${deleteTarget.id}/delete`, {
        method: 'POST',
        body: JSON.stringify({
          confirmed: true,
          reason: deleteReason.trim(),
        }),
      });
      setSuccessMsg(
        res.message ||
          `Deleted ${deleteTarget.recordCode}. Encrypted biometric template erased; person may re-verify.`
      );
      setDeleteTarget(null);
      setDeleteReason('');
      setDeleteConfirmed(false);
      await loadRecords();
      onStatsChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete demo record');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Public Live Demo Verification Management</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Isolated demo biometric registry enforcing 1 verification per person. Raw embeddings are never exposed.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('json')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={loadRecords}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {successMsg && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 flex items-center justify-between">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Summary KPI Grid */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: 'Active Verified Faces', value: summary.activeDemoRecords, tone: 'text-emerald-700' },
            { label: 'Blocked Repeat Tries', value: summary.blockedRepeatAttempts, tone: 'text-amber-700' },
            { label: 'Total Attempts', value: summary.totalDemoAttempts, tone: 'text-slate-900' },
            { label: 'Today Verified', value: summary.todayDemoVerifications, tone: 'text-blue-700' },
            { label: 'Failed Quality / Liveness', value: summary.failedDemoAttempts, tone: 'text-red-700' },
            { label: 'Cleared / Deleted', value: summary.deletedDemoRecords, tone: 'text-slate-600' },
          ].map((card) => (
            <div key={card.label} className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
              <div className="text-[11px] font-medium text-slate-500">{card.label}</div>
              <div className={`mt-1 text-xl font-bold font-mono tabular-nums ${card.tone}`}>
                {card.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
        <div className="md:col-span-2">
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Search Demo Ref / IP / Reason
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="DEMO-VER-..., IP, language..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">Status</label>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | 'active' | 'deleted');
              setPage(1);
            }}
            className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active (Blocked from Re-Verify)</option>
            <option value="deleted">Deleted (Reset Allowed)</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">From Date</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">To Date</label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {/* Records Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto shadow-xs">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 font-medium">
            <tr>
              <th className="py-3 px-4">Demo Ref Code</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Verified At</th>
              <th className="py-3 px-4">Quality / Liveness</th>
              <th className="py-3 px-4">Blocked Repeats</th>
              <th className="py-3 px-4">Language / Template</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
            {loading && records.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center font-sans text-slate-500">
                  Loading demo verification records...
                </td>
              </tr>
            ) : records.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center font-sans text-slate-500">
                  No demo verification records match the current filters.
                </td>
              </tr>
            ) : (
              records.map((rec) => (
                <tr key={rec.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-semibold text-slate-900">
                    <div>{rec.recordCode}</div>
                    <div className="text-[11px] text-slate-400 font-normal">{rec.ipAddress || '—'}</div>
                  </td>
                  <td className="py-3 px-4 font-sans">
                    {rec.status === 'active' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 font-medium text-[11px]">
                        <CheckCircle2 className="w-3 h-3" />
                        Active Verified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-600 font-medium text-[11px]">
                        Deleted / Reset
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-slate-600">
                    <div>{new Date(rec.verifiedAt).toLocaleString()}</div>
                    {rec.deletedAt && (
                      <div className="text-[11px] text-red-600">
                        Del: {new Date(rec.deletedAt).toLocaleDateString()}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-slate-700">
                    {(rec.qualityScore * 100).toFixed(0)}% / {(rec.livenessScore * 100).toFixed(0)}%
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={
                        rec.blockedAttemptCount > 0 ? 'text-amber-700 font-semibold' : 'text-slate-500'
                      }
                    >
                      {rec.blockedAttemptCount}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-600">
                    <div>{rec.voiceLanguage.toUpperCase()}</div>
                    <div className="text-[11px] text-slate-400">
                      {rec.templateStored
                        ? `AES-256 (${rec.embeddingDim}d${rec.hasNeuralDescriptor ? ' ResNet' : ''})`
                        : 'Template Erased'}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right font-sans">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openDetail(rec.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Eye className="w-3 h-3" />
                        Inspect
                      </button>
                      {rec.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteTarget(rec);
                            setDeleteReason('');
                            setDeleteConfirmed(false);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-red-50 border border-red-200 text-red-700 hover:bg-red-100 rounded-lg whitespace-nowrap"
                        >
                          <Trash2 className="w-3 h-3" />
                          Delete & Reset
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span>
            Showing page {page} of {totalPages} ({totalCount} total records)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 border border-slate-300 rounded-lg disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1 border border-slate-300 rounded-lg disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Recent Attempts + Deletion Logs Side-by-Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Recent Public Demo Attempts</h3>
          <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
            {recentAttempts.length === 0 ? (
              <p className="text-slate-500">No demo attempts logged yet.</p>
            ) : (
              recentAttempts.slice(0, 20).map((att) => (
                <div
                  key={att.id}
                  className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-slate-800 truncate">
                      {att.attemptCode} · {att.outcome}
                    </div>
                    <div className="text-slate-500 truncate">{att.reason || att.errorCode}</div>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap shrink-0">
                    {new Date(att.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Super Admin Deletion Audit History</h3>
          <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
            {deletionLogs.length === 0 ? (
              <p className="text-slate-500">No demo records have been deleted.</p>
            ) : (
              deletionLogs.map((dl) => (
                <div
                  key={dl.id}
                  className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1"
                >
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-semibold text-slate-900">{dl.recordCode}</span>
                    <span className="text-[11px] text-slate-500">
                      {new Date(dl.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-slate-700">Reason: {dl.reason}</div>
                  <div className="text-[11px] text-slate-500">
                    Cleared by: {dl.deletedByEmail || dl.deletedByUid}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Record Inspection Modal */}
      {detailData && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto shadow-xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Demo Record · {detailData.record.recordCode}
                </h3>
                <p className="text-xs text-slate-500">
                  Status: {detailData.record.status} · Consent {detailData.record.consentVersion}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailData(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-xl p-4 font-mono tabular-nums">
              <div>Quality: {(detailData.record.qualityScore * 100).toFixed(1)}%</div>
              <div>Liveness: {(detailData.record.livenessScore * 100).toFixed(1)}%</div>
              <div>Dim: {detailData.record.embeddingDim}d</div>
              <div>Neural: {detailData.record.hasNeuralDescriptor ? 'ResNet-34' : 'Hybrid'}</div>
              <div>Blocked Tries: {detailData.record.blockedAttemptCount}</div>
              <div>Template Stored: {detailData.record.templateStored ? 'Yes (AES-GCM)' : 'Erased'}</div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-slate-700 uppercase mb-2">
                Attempt Timeline ({detailData.attempts.length})
              </h4>
              <div className="space-y-1.5 text-xs">
                {detailData.attempts.map((a) => (
                  <div key={a.id} className="p-2.5 rounded-lg border border-slate-200 flex justify-between gap-3">
                    <div>
                      <span className="font-mono font-semibold">{a.outcome}</span>
                      {a.similarityScore !== null && a.similarityScore !== undefined && (
                        <span className="ml-2 font-mono text-amber-700">
                          Sim {(a.similarityScore * 100).toFixed(1)}%
                        </span>
                      )}
                      <div className="text-slate-500">{a.reason}</div>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
                      {new Date(a.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {detailData.deletionLogs.length > 0 && (
              <div>
                <h4 className="text-xs font-bold text-slate-700 uppercase mb-2">Deletion Audit</h4>
                {detailData.deletionLogs.map((dl) => (
                  <div key={dl.id} className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs">
                    <div className="font-semibold text-red-900">{dl.reason}</div>
                    <div className="text-red-700 text-[11px]">
                      By {dl.deletedByEmail} at {new Date(dl.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mandatory Reason Deletion Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full shadow-xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-red-50 text-red-600 shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Erase Demo Verification & Allow Re-Test
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Deleting <strong className="font-mono">{deleteTarget.recordCode}</strong> permanently wipes its encrypted facial template so that person can run the public live demo again.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mandatory Audit Reason (min 5 characters) *
              </label>
              <textarea
                rows={3}
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="e.g., User requested demo reset or QA re-verification approval"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={deleteConfirmed}
                onChange={(e) => setDeleteConfirmed(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-red-600"
              />
              <span>
                I confirm permanent erasure of the encrypted demo facial template and audit logging of this action.
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting || !deleteConfirmed || deleteReason.trim().length < 5}
                onClick={executeDeletion}
                className="px-4 py-2 text-xs font-semibold bg-red-600 hover:bg-red-700 disabled:opacity-45 text-white rounded-lg"
              >
                {deleting ? 'Deleting Template...' : 'Confirm Erase & Reset'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
