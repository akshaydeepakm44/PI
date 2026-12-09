import React, { useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, XCircle, AlertTriangle, MessageSquare, FileText, Globe, Building2, ShieldCheck, MapPin, UserCheck } from 'lucide-react';
import { adminApi } from '../../services/api';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Badge } from '../../components/common/Badge';

export const AdminBuilderDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const appId = parseInt(id || '0', 10);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const { data: app, isLoading } = useQuery({
    queryKey: ['admin-builder-detail', appId],
    queryFn: () => adminApi.getBuilderDetail(appId),
    enabled: appId > 0,
  });

  if (isLoading) return <LoadingSpinner message="Loading builder application..." />;
  if (!app) return <div className="p-6 text-sm text-rose-600">Builder application not found.</div>;

  const runAction = async (kind: 'approve' | 'reject' | 'suspend' | 'info') => {
    setError(null);
    setNotice(null);
    if (kind !== 'approve' && reason.trim().length < 3) {
      setError('Please enter a reason or feedback message (min 3 characters).');
      return;
    }
    setBusy(true);
    try {
      if (kind === 'approve') await adminApi.approveBuilder(appId, reason.trim());
      else if (kind === 'reject') await adminApi.rejectBuilder(appId, reason.trim());
      else if (kind === 'suspend') await adminApi.suspendBuilder(appId, reason.trim());
      else await adminApi.requestBuilderInfo(appId, reason.trim());

      setReason('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-builder-detail', appId] }),
        queryClient.invalidateQueries({ queryKey: ['admin-builders'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-pending-builders'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-dashboard-stats'] }),
      ]);

      if (kind === 'approve') {
        navigate('/admin/builders', {
          state: { notice: `${app.company_name} has been approved.` },
        });
        return;
      }

      setNotice(`Action '${kind}' completed and builder notified.`);
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-10">
      <div className="flex items-center justify-between">
        <Link
          to="/admin/builders"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 px-3 py-1.5 rounded-lg shadow-2xs transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Builder Applications
        </Link>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 pb-5 border-b border-slate-100">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{app.company_name}</h1>
              <Badge variant={app.status === 'approved' ? 'verified' : app.status === 'pending' ? 'warn' : 'danger'}>
                {app.status.toUpperCase()}
              </Badge>
            </div>
            <p className="text-sm text-slate-500">
              Applicant: <span className="font-medium text-slate-700">{app.applicant_name}</span> ({app.applicant_email}) • {app.applicant_phone}
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="bg-slate-50/80 border border-slate-200/70 rounded-xl p-4 space-y-1">
            <dt className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-slate-400" /> Website
            </dt>
            <dd className="font-semibold text-slate-900 break-all">{app.website || 'Not provided'}</dd>
          </div>
          <div className="bg-slate-50/80 border border-slate-200/70 rounded-xl p-4 space-y-1">
            <dt className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-slate-400" /> GSTIN / CIN
            </dt>
            <dd className="font-semibold text-slate-900">{app.gstin_cin || 'Not provided'}</dd>
          </div>
          <div className="bg-slate-50/80 border border-slate-200/70 rounded-xl p-4 space-y-1">
            <dt className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-slate-400" /> RERA Registration
            </dt>
            <dd className="font-semibold text-slate-900">{app.rera_registration || 'Not provided'}</dd>
          </div>
          <div className="bg-slate-50/80 border border-slate-200/70 rounded-xl p-4 space-y-1">
            <dt className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-slate-400" /> Authorised Representative
            </dt>
            <dd className="font-semibold text-slate-900">
              {app.authorized_rep_name} ({app.authorized_rep_phone})
            </dd>
          </div>
          <div className="sm:col-span-2 bg-slate-50/80 border border-slate-200/70 rounded-xl p-4 space-y-1">
            <dt className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-slate-400" /> Registered Address
            </dt>
            <dd className="font-semibold text-slate-900">{app.address || 'Not provided'}</dd>
          </div>
        </dl>

        <div className="pt-4 border-t border-slate-100 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5" /> Uploaded Documents
          </h2>
          {(app.documents || []).length === 0 ? (
            <p className="text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-lg px-4 py-3">
              No documents submitted.
            </p>
          ) : (
            <ul className="space-y-2 text-xs">
              {app.documents.map((d: any, idx: number) => (
                <li key={idx} className="flex items-center justify-between bg-slate-50 px-4 py-2.5 rounded-lg border border-slate-200">
                  <span className="font-medium text-slate-800">{d.name}</span>
                  {d.url && (
                    <a href={d.url} target="_blank" rel="noreferrer" className="text-emerald-800 font-semibold hover:underline">
                      Open Document
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {app.rejection_reason && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
            <strong>Previous Rejection/Suspension Reason:</strong> {app.rejection_reason}
          </div>
        )}
        {app.admin_feedback && (
          <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800">
            <strong>Admin Feedback:</strong> {app.admin_feedback}
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-6 sm:p-8 space-y-5">
        <div>
          <h2 className="text-base font-bold text-slate-900">Review Decision</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Approving immediately returns you to the Builder Applications list and notifies the builder.
          </p>
        </div>

        {notice && <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">{notice}</div>}
        {error && <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">{error}</div>}

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Reason / Admin Feedback (required for Reject, Suspend, or Request Info)
          </label>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Enter verification notes, missing document details, or rejection reason..."
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => runAction('approve')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold whitespace-nowrap shadow-2xs transition-colors disabled:opacity-60 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" /> Approve Builder
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => runAction('info')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold whitespace-nowrap shadow-2xs transition-colors disabled:opacity-60 cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" /> Request Additional Info
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => runAction('reject')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold whitespace-nowrap shadow-2xs transition-colors disabled:opacity-60 cursor-pointer"
          >
            <XCircle className="w-4 h-4" /> Reject
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => runAction('suspend')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-rose-300 bg-white text-rose-700 hover:bg-rose-50 text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-60 cursor-pointer"
          >
            <AlertTriangle className="w-4 h-4" /> Suspend Builder
          </button>
        </div>
      </div>
    </div>
  );
};
