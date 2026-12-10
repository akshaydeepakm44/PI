import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, CheckCircle2, XCircle, AlertTriangle, Upload } from 'lucide-react';
import { builderApi } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Badge } from '../../components/common/Badge';

function formatApiError(detail: unknown, fallback: string): string {
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    const msgs = detail
      .map((item: any) => {
        if (typeof item === 'string') return item;
        if (item && typeof item.msg === 'string') {
          const field = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : null;
          return field ? `${String(field).replace(/_/g, ' ')}: ${item.msg}` : item.msg;
        }
        return null;
      })
      .filter(Boolean);
    if (msgs.length > 0) return msgs.join('; ');
  }
  if (detail && typeof detail === 'object' && typeof (detail as any).message === 'string') {
    return (detail as any).message;
  }
  return fallback;
}

export const BuilderApplicationStatusPage: React.FC = () => {
  const { refreshUser } = useAuth();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['builder-application-status'],
    queryFn: () => builderApi.getApplicationStatus(),
  });

  const [companyName, setCompanyName] = useState('');
  const [website, setWebsite] = useState('');
  const [address, setAddress] = useState('');
  const [gstinCin, setGstinCin] = useState('');
  const [reraRegistration, setReraRegistration] = useState('');
  const [repName, setRepName] = useState('');
  const [repPhone, setRepPhone] = useState('');
  const [documents, setDocuments] = useState<Array<{ name: string; url: string; size?: number }>>([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (data?.application) {
      const a = data.application;
      setCompanyName(a.company_name || '');
      setWebsite(a.website || '');
      setAddress(a.address || '');
      setGstinCin(a.gstin_cin || '');
      setReraRegistration(a.rera_registration || '');
      setRepName(a.authorized_rep_name || '');
      setRepPhone(a.authorized_rep_phone || '');
      setDocuments(a.documents || []);
    }
    refreshUser();
  }, [data, refreshUser]);

  if (isLoading) return <LoadingSpinner message="Loading application status..." />;

  const status = data?.builder_status || 'pending';
  const app = data?.application;

  const handleUploadDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const uploaded = await builderApi.uploadApplicationDocument(file);
      setDocuments((prev) => [...prev, uploaded]);
    } catch (err: any) {
      setError(formatApiError(err?.response?.data?.detail, 'Document upload failed.'));
    } finally {
      setUploading(false);
    }
  };

  const handleResubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    if (!companyName.trim() || companyName.trim().length < 2) {
      setError('Company Name must be at least 2 characters.');
      return;
    }
    if (!address.trim() || address.trim().length < 4) {
      setError('Address must be at least 4 characters.');
      return;
    }
    if (!repName.trim() || repName.trim().length < 2) {
      setError('Authorised Rep Name must be at least 2 characters.');
      return;
    }
    if (!repPhone.trim() || repPhone.trim().length < 7) {
      setError('Authorised Rep Phone must be at least 7 digits.');
      return;
    }
    if (!gstinCin.trim() && !reraRegistration.trim()) {
      setError('Please provide either GSTIN / CIN or RERA Registration.');
      return;
    }
    setSaving(true);
    const payload = {
      company_name: companyName.trim(),
      website: website.trim() || null,
      address: address.trim(),
      gstin_cin: gstinCin.trim() || null,
      rera_registration: reraRegistration.trim() || null,
      authorized_rep_name: repName.trim(),
      authorized_rep_phone: repPhone.trim(),
      documents,
    };
    try {
      if (!app) {
        await builderApi.createApplication(payload);
        setMessage('Builder onboarding application submitted for admin review.');
      } else {
        await builderApi.resubmitApplication(payload);
        setMessage('Application updated and resubmitted for admin review.');
      }
      await refreshUser();
      queryClient.invalidateQueries({ queryKey: ['builder-application-status'] });
    } catch (err: any) {
      setError(formatApiError(err?.response?.data?.detail, 'Could not submit application.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            {status === 'approved' && <CheckCircle2 className="w-7 h-7 text-emerald-700" />}
            {(status === 'pending' || status === 'incomplete') && <Clock className="w-7 h-7 text-amber-600" />}
            {status === 'rejected' && <XCircle className="w-7 h-7 text-rose-600" />}
            {status === 'suspended' && <AlertTriangle className="w-7 h-7 text-rose-700" />}
            <div>
              <h1 className="text-xl font-bold text-slate-900">Builder Application Status</h1>
              <p className="text-xs text-slate-500">{app?.company_name || 'Builder Account'}</p>
            </div>
          </div>
          <Badge variant={status === 'approved' ? 'verified' : status === 'pending' || status === 'incomplete' ? 'warn' : 'danger'}>
            {status === 'incomplete' ? 'ONBOARDING REQUIRED' : status.toUpperCase()}
          </Badge>
        </div>

        {status === 'incomplete' && (
          <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900" data-testid="builder-incomplete-banner">
            Please complete and submit your builder onboarding details below. Your application will only be sent to the admin for review after you submit this form.
          </div>
        )}

        {status === 'pending' && (
          <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
            Your builder application is currently <strong>PENDING</strong> admin approval. You cannot create, edit, or publish property listings until an administrator approves your account.
          </div>
        )}

        {status === 'approved' && (
          <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-4">
            <span>Your builder account is approved! You have full access to create and submit property listings.</span>
            <Link to="/builder/dashboard" className="px-3 py-1.5 rounded-lg bg-emerald-800 text-white font-semibold shrink-0">
              Go to Dashboard
            </Link>
          </div>
        )}

        {status === 'rejected' && (
          <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900">
            <p className="font-bold">Application Rejected</p>
            <p className="mt-1">Reason: {app?.rejection_reason || 'Please review your company details and resubmit.'}</p>
          </div>
        )}

        {status === 'suspended' && (
          <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900">
            <p className="font-bold">Account Suspended</p>
            <p className="mt-1">Reason: {app?.rejection_reason || 'Contact platform support for assistance.'}</p>
          </div>
        )}

        {app?.admin_feedback && (
          <div className="p-4 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900">
            <p className="font-bold">Admin Feedback</p>
            <p className="mt-1">{app.admin_feedback}</p>
          </div>
        )}
      </div>

      {status !== 'suspended' && (
        <form onSubmit={handleResubmit} className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900">
            {!app
              ? 'Complete Your Builder Onboarding Application'
              : status === 'rejected' || app.admin_feedback
              ? 'Update & Resubmit Application'
              : 'Submitted Details'}
          </h2>
          {message && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">{message}</div>}
          {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Company Name *</label>
              <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300" required />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Website</label>
              <input value={website} onChange={(e) => setWebsite(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Address *</label>
              <textarea rows={2} value={address} onChange={(e) => setAddress(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300" required />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">GSTIN / CIN *</label>
              <input value={gstinCin} onChange={(e) => setGstinCin(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">RERA Registration</label>
              <input value={reraRegistration} onChange={(e) => setReraRegistration(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Authorised Rep Name *</label>
              <input value={repName} onChange={(e) => setRepName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300" required />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Authorised Rep Phone *</label>
              <input value={repPhone} onChange={(e) => setRepPhone(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300" required />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">Supporting Documents ({documents.length})</label>
            {documents.length > 0 && (
              <ul className="space-y-1 text-xs text-slate-600">
                {documents.map((d, idx) => (
                  <li key={idx} className="flex items-center justify-between bg-slate-50 px-3 py-1.5 rounded border border-slate-200">
                    <span>{d.name}</span>
                    {d.url && (
                      <a href={d.url} target="_blank" rel="noreferrer" className="text-emerald-800 underline">
                        Open
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>{uploading ? 'Uploading...' : 'Attach Supporting Document (PDF/Image)'}</span>
              <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={handleUploadDoc} className="hidden" disabled={uploading} />
            </label>
          </div>

          {status !== 'approved' && (
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-[#10261a] text-white text-sm font-semibold hover:bg-[#193b28] disabled:opacity-60"
            >
              {saving ? 'Submitting...' : !app ? 'Submit Application for Admin Review' : 'Save & Resubmit Application'}
            </button>
          )}
        </form>
      )}
    </div>
  );
};
