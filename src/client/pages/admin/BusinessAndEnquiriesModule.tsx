import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Save, Trash2, Search, CheckCircle2, RefreshCw } from 'lucide-react';

interface ModuleProps {
  apiFetch: <T = unknown>(path: string, options?: RequestInit) => Promise<T>;
  loadAdminData: () => Promise<void>;
  setErrorMsg: (msg: string) => void;
  setSuccessMsg: (msg: string) => void;
}

const ENQUIRY_REASONS = [
  'All Reasons',
  'FaceAuth SDK Enquiry',
  'Subscription Plan Enquiry',
  'Pricing Enquiry',
  'Technical Support',
  'SDK Integration Help',
  'Payment Related',
  'Partnership / Business Enquiry',
  'Other',
];

export function CompanyProfileSettingsPanel({
  apiFetch,
  setErrorMsg,
  setSuccessMsg,
}: Omit<ModuleProps, 'loadAdminData'>) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [companyName, setCompanyName] = useState('INCORRUPT PRIVATE LIMITED');
  const [companyLogoUrl, setCompanyLogoUrl] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [cinNumber, setCinNumber] = useState('');
  const [registeredOfficeAddress, setRegisteredOfficeAddress] = useState('');
  const [businessContactNumber, setBusinessContactNumber] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [defaultWhatsappMessage, setDefaultWhatsappMessage] = useState('');
  const [officialEmail, setOfficialEmail] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [businessHours, setBusinessHours] = useState('');
  const [contactPersonName, setContactPersonName] = useState('');
  const [companyDescription, setCompanyDescription] = useState('');

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ profile: any }>('/api/admin/company-profile');
      if (res.profile) {
        const p = res.profile;
        setCompanyName(p.companyName || 'INCORRUPT PRIVATE LIMITED');
        setCompanyLogoUrl(p.companyLogoUrl || '');
        setGstNumber(p.gstNumber || '');
        setCinNumber(p.cinNumber || '');
        setRegisteredOfficeAddress(p.registeredOfficeAddress || '');
        setBusinessContactNumber(p.businessContactNumber || '');
        setWhatsappNumber(p.whatsappNumber || '');
        setDefaultWhatsappMessage(p.defaultWhatsappMessage || '');
        setOfficialEmail(p.officialEmail || '');
        setSupportEmail(p.supportEmail || '');
        setWebsiteUrl(p.websiteUrl || '');
        setBusinessHours(p.businessHours || '');
        setContactPersonName(p.contactPersonName || '');
        setCompanyDescription(p.companyDescription || '');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load company profile');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, setErrorMsg]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleLogoUpload = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCompanyLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    try {
      await apiFetch('/api/admin/company-profile', {
        method: 'PATCH',
        body: JSON.stringify({
          companyName,
          companyLogoUrl,
          gstNumber,
          cinNumber,
          registeredOfficeAddress,
          businessContactNumber,
          whatsappNumber,
          defaultWhatsappMessage,
          officialEmail,
          supportEmail,
          websiteUrl,
          businessHours,
          contactPersonName,
          companyDescription,
        }),
      });
      setSuccessMsg('Public Company Profile & WhatsApp contact settings saved.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save company profile');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-slate-500">
        Loading Company Profile & Contact Settings...
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSave}
      className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 text-xs shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-2.5">
          <Building2 className="w-5 h-5 text-blue-600 shrink-0" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">Company Profile & Public Contact Settings</h2>
            <p className="text-slate-500">
              Values saved here populate the public Contact Us section and WhatsApp direct support links. Leave optional fields blank to hide them publicly.
            </p>
          </div>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Saving...' : 'Save Company Profile'}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-slate-600 font-medium mb-1">Company Legal Name *</label>
          <input
            required
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            className="w-full px-3 py-2 bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>
        <div>
          <label className="block text-slate-600 font-medium mb-1">Contact Person / Representative</label>
          <input
            value={contactPersonName}
            onChange={(e) => setContactPersonName(e.target.value)}
            placeholder="e.g. Enterprise Licensing Desk"
            className="w-full px-3 py-2 bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>

        <div>
          <label className="block text-slate-600 font-medium mb-1">GST Number (Optional — leave blank if unregistered)</label>
          <input
            value={gstNumber}
            onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
            placeholder="15-character GSTIN e.g. 27ABCDE1234F1Z5"
            maxLength={15}
            className="w-full px-3 py-2 font-mono uppercase bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>
        <div>
          <label className="block text-slate-600 font-medium mb-1">CIN Number (Optional)</label>
          <input
            value={cinNumber}
            onChange={(e) => setCinNumber(e.target.value.toUpperCase())}
            placeholder="Corporate Identification Number"
            className="w-full px-3 py-2 font-mono uppercase bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>

        <div>
          <label className="block text-slate-600 font-medium mb-1">Official Business Email</label>
          <input
            type="email"
            value={officialEmail}
            onChange={(e) => setOfficialEmail(e.target.value)}
            placeholder="contact@incorruptprivatelimited.com"
            className="w-full px-3 py-2 bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>
        <div>
          <label className="block text-slate-600 font-medium mb-1">Support Desk Email</label>
          <input
            type="email"
            value={supportEmail}
            onChange={(e) => setSupportEmail(e.target.value)}
            placeholder="support@incorruptprivatelimited.com"
            className="w-full px-3 py-2 bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>

        <div>
          <label className="block text-slate-600 font-medium mb-1">Business Contact Phone Number</label>
          <input
            value={businessContactNumber}
            onChange={(e) => setBusinessContactNumber(e.target.value)}
            placeholder="+91 98765 43210"
            className="w-full px-3 py-2 font-mono bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>
        <div>
          <label className="block text-slate-600 font-medium mb-1">WhatsApp Support Number (Include Country Code)</label>
          <input
            value={whatsappNumber}
            onChange={(e) => setWhatsappNumber(e.target.value)}
            placeholder="+919876543210"
            className="w-full px-3 py-2 font-mono bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>

        <div>
          <label className="block text-slate-600 font-medium mb-1">Website URL</label>
          <input
            value={websiteUrl}
            onChange={(e) => setWebsiteUrl(e.target.value)}
            placeholder="https://incorruptfaceauth.com"
            className="w-full px-3 py-2 font-mono bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>
        <div>
          <label className="block text-slate-600 font-medium mb-1">Business Hours</label>
          <input
            value={businessHours}
            onChange={(e) => setBusinessHours(e.target.value)}
            placeholder="Mon–Sat, 09:30 AM – 06:30 PM IST"
            className="w-full px-3 py-2 bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      <div>
        <label className="block text-slate-600 font-medium mb-1">Default WhatsApp Pre-filled Intro Message</label>
        <input
          value={defaultWhatsappMessage}
          onChange={(e) => setDefaultWhatsappMessage(e.target.value)}
          placeholder="Hello INCORRUPT PRIVATE LIMITED, I am reaching out from the INCORRUPT FaceAuth SDK website."
          className="w-full px-3 py-2 bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
        />
      </div>

      <div>
        <label className="block text-slate-600 font-medium mb-1">Registered Office Address</label>
        <textarea
          rows={2}
          value={registeredOfficeAddress}
          onChange={(e) => setRegisteredOfficeAddress(e.target.value)}
          placeholder="Full corporate registered office address"
          className="w-full px-3 py-2 bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
        />
      </div>

      <div>
        <label className="block text-slate-600 font-medium mb-1">Public Company Description</label>
        <textarea
          rows={3}
          value={companyDescription}
          onChange={(e) => setCompanyDescription(e.target.value)}
          placeholder="Short commercial overview shown in the website Contact & About card"
          className="w-full px-3 py-2 bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center pt-1">
        <div>
          <label className="block text-slate-600 font-medium mb-1">Company Logo URL (or Upload Image)</label>
          <input
            value={companyLogoUrl}
            onChange={(e) => setCompanyLogoUrl(e.target.value)}
            placeholder="https://... or uploaded data URL"
            className="w-full px-3 py-2 font-mono bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
          <input
            type="file"
            accept="image/*"
            onChange={(e) => handleLogoUpload(e.target.files?.[0])}
            className="mt-2 text-xs text-slate-600"
          />
        </div>
        {companyLogoUrl && (
          <div className="flex items-center gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50">
            <img
              src={companyLogoUrl}
              alt="Company Logo Preview"
              referrerPolicy="no-referrer"
              className="h-12 w-12 object-contain rounded border border-slate-200 bg-white p-1"
            />
            <button
              type="button"
              onClick={() => setCompanyLogoUrl('')}
              className="text-red-600 hover:underline font-medium"
            >
              Remove Logo
            </button>
          </div>
        )}
      </div>
    </form>
  );
}

export function WebsiteEnquiriesPanel({
  apiFetch,
  loadAdminData,
  setErrorMsg,
  setSuccessMsg,
}: ModuleProps) {
  const [enquiries, setEnquiries] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [reasonFilter, setReasonFilter] = useState('all');
  const [notesDraft, setNotesDraft] = useState<Record<number, string>>({});

  const fetchEnquiries = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        reason: reasonFilter,
        search,
      });
      const res = await apiFetch<{ enquiries: any[] }>(`/api/admin/enquiries?${qs.toString()}`);
      setEnquiries(res.enquiries || []);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load website enquiries');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, statusFilter, reasonFilter, search, setErrorMsg]);

  useEffect(() => {
    fetchEnquiries();
  }, [fetchEnquiries]);

  const handleUpdate = async (id: number, status?: string, internalNotes?: string) => {
    setErrorMsg('');
    try {
      await apiFetch(`/api/admin/enquiries/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...(status ? { status } : {}),
          ...(internalNotes !== undefined ? { internalNotes } : {}),
        }),
      });
      setSuccessMsg('Enquiry updated.');
      await Promise.all([fetchEnquiries(), loadAdminData()]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update enquiry');
    }
  };

  const handleDelete = async (id: number, code: string) => {
    setErrorMsg('');
    try {
      await apiFetch(`/api/admin/enquiries/${id}`, { method: 'DELETE' });
      setSuccessMsg(`Enquiry ${code} deleted.`);
      await Promise.all([fetchEnquiries(), loadAdminData()]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete enquiry');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-xs shadow-xs">
        <div className="relative flex-1 min-w-56">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reference code, visitor name, email, phone, message..."
            className="w-full pl-8 pr-3 py-2 bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
        >
          <option value="all">All Statuses</option>
          <option value="new">New</option>
          <option value="in_progress">In Progress</option>
          <option value="responded">Responded</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
        </select>
        <select
          value={reasonFilter}
          onChange={(e) => setReasonFilter(e.target.value)}
          className="px-3 py-2 bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
        >
          {ENQUIRY_REASONS.map((r) => (
            <option key={r} value={r === 'All Reasons' ? 'all' : r}>
              {r}
            </option>
          ))}
        </select>
        <button
          onClick={fetchEnquiries}
          className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 text-slate-700 bg-white rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {enquiries.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          {loading ? 'Loading website enquiries...' : 'No website enquiries matching your filters.'}
        </div>
      ) : (
        <div className="space-y-3">
          {enquiries.map((enq) => {
            const draftVal = notesDraft[enq.id] ?? enq.internalNotes ?? '';
            return (
              <div
                key={enq.id}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 tabular-nums">{enq.enquiryCode}</span>
                      <span className="font-semibold text-sm text-slate-900">{enq.visitorName}</span>
                      <span className="text-slate-500">· {enq.reason}</span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {enq.email} · {enq.mobileNumber} · Source: {enq.sourceChannel || 'website_form'} ·{' '}
                      {new Date(enq.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={enq.status}
                      onChange={(e) => handleUpdate(enq.id, e.target.value, undefined)}
                      className="px-2.5 py-1.5 font-mono uppercase bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    >
                      <option value="new">NEW</option>
                      <option value="in_progress">IN_PROGRESS</option>
                      <option value="responded">RESPONDED</option>
                      <option value="resolved">RESOLVED</option>
                      <option value="closed">CLOSED</option>
                    </select>
                    <button
                      onClick={() => handleDelete(enq.id, enq.enquiryCode)}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                      title="Delete Enquiry"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 whitespace-pre-wrap text-slate-700">
                  {enq.message}
                </div>

                <div className="flex flex-wrap gap-2 items-center">
                  <input
                    value={draftVal}
                    onChange={(e) => setNotesDraft((prev) => ({ ...prev, [enq.id]: e.target.value }))}
                    placeholder="Internal Owner follow-up notes..."
                    className="flex-1 min-w-56 px-3 py-1.5 bg-white text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                  <button
                    onClick={() => handleUpdate(enq.id, undefined, draftVal)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold border border-slate-300 text-slate-800 bg-white rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" /> Save Note
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
