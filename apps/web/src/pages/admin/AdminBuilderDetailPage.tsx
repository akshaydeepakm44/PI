import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, XCircle, AlertTriangle, MessageSquare } from 'lucide-react';
import { adminApi } from '../../services/api';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Badge } from '../../components/common/Badge';

export const AdminBuilderDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const appId = parseInt(id || '0', 10);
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
      setNotice(`Action '${kind}' completed and builder notified.`);
      queryClient.invalidateQueries({ queryKey: ['admin-builder-detail', appId] });
      queryClient.invalidateQueries({ queryKey: ['admin-builders'] });
      queryClient.invalidateQueries({ queryKey: ['admin-pending-builders'] });
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard-stats'] });
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <Link to="/admin/builders" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900">
        <ArrowLeft className="w-4 h-4" /> Back to Builder Applications
      </Link>

      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{app.company_name}</h1>
            <p className="text-sm text-slate-500">
              Applicant: {app.applicant_name} ({app.applicant_email}) • {app.applicant_phone}
            </p>
          </div>
          <Badge variant={app.status === 'approved' ? 'verified' : app.status === 'pending' ? 'warn' : 'danger'}>
            {app.status.toUpperCase()}
          </Badge>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Website</dt>
            <dd className="font-medium text-slate-900">{app.website || 'Not provided'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">GSTIN / CIN</dt>
            <dd className="font-medium text-slate-900">{app.gstin_cin || 'Not provided'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">RERA Registration</dt>
            <dd className="font-medium text-slate-900">{app.rera_registration || 'Not provided'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Authorised Representative</dt>
            <dd className="font-medium text-slate-900">
              {app.authorized_rep_name} ({app.authorized_rep_phone})
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-slate-500">Address</dt>
            <dd className="font-medium text-slate-900">{app.address}</dd>
          </div>
        </dl>

        <div className="pt-3 border-t border-slate-100">
          <h2 className="text-xs font-bold uppercase text-slate-500 mb-2">Uploaded Documents</h2>
          {(app.documents || []).length === 0 ? (
            <p className="text-xs text-slate-500">No documents submitted.</p>
          ) : (
            <ul className="space-y-1 text-xs">
              {app.documents.map((d: any, idx: number) => (
                <li key={idx} className="flex items-center justify-between bg-slate-50 px-3 py-2 rounded border border-slate-200">
                  <span>{d.name}</span>
                  {d.url && (
                    <a href={d.url} target="_blank" rel="noreferrer" className="text-emerald-800 font-semibold underline">
                      Open
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {app.rejection_reason && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
            <strong>Previous Rejection/Suspension Reason:</strong> {app.rejection_reason}
          </div>
        )}
        {app.admin_feedback && (
          <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-800">
            <strong>Admin Feedback:</strong> {app.admin_feedback}
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
        <h2 className="text-base font-bold text-slate-900">Review Decision</h2>
        {notice && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}
        {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{error}</div>}

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Reason / Admin Feedback (required for Reject, Suspend, or Request Info)
          </label>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Enter verification notes, missing document details, or rejection reason..."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => runAction('approve')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" /> Approve Builder
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => runAction('info')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-60"
          >
            <MessageSquare className="w-4 h-4" /> Request Additional Info
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => runAction('reject')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60"
          >
            <XCircle className="w-4 h-4" /> Reject
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => runAction('suspend')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-semibold disabled:opacity-60"
          >
            <AlertTriangle className="w-4 h-4" /> Suspend Builder
          </button>
        </div>
      </div>
    </div>
  );
};
