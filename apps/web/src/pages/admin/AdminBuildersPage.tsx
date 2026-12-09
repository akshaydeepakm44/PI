import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { adminApi } from '../../services/api';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Badge } from '../../components/common/Badge';

export const AdminBuildersPage: React.FC = () => {
  const location = useLocation();
  const initialNotice = (location.state as { notice?: string } | null)?.notice || null;
  const [notice, setNotice] = useState<string | null>(initialNotice);
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const { data: builders = [], isLoading } = useQuery({
    queryKey: ['admin-builders', statusFilter],
    queryFn: () => adminApi.getBuilders(statusFilter),
    refetchInterval: 20000,
  });

  if (isLoading) return <LoadingSpinner message="Loading builder applications..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Builder Applications</h1>
          <p className="text-sm text-slate-500">Review builder registrations and approve, reject, or suspend accounts.</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['all', 'pending', 'approved', 'rejected', 'suspended'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                statusFilter === st ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-700 hover:text-emerald-900 font-semibold"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b border-slate-200">
            <tr>
              <th className="py-3 px-4">Company</th>
              <th className="py-3 px-4">Applicant</th>
              <th className="py-3 px-4">Contact</th>
              <th className="py-3 px-4">RERA / GSTIN</th>
              <th className="py-3 px-4">Docs</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {builders.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  No builder applications match this filter.
                </td>
              </tr>
            ) : (
              builders.map((b: any) => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-semibold text-slate-900">{b.company_name}</td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-800">{b.applicant_name}</div>
                    <div className="text-xs text-slate-500">{new Date(b.created_at).toLocaleDateString()}</div>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    <div>{b.applicant_email}</div>
                    <div>{b.applicant_phone}</div>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    <div>RERA: {b.rera_registration || '—'}</div>
                    <div>GSTIN: {b.gstin_cin || '—'}</div>
                  </td>
                  <td className="py-3 px-4 text-xs">{(b.documents || []).length}</td>
                  <td className="py-3 px-4">
                    <Badge variant={b.status === 'approved' ? 'verified' : b.status === 'pending' ? 'warn' : 'danger'}>
                      {b.status}
                    </Badge>
                  </td>
                  <td className="py-3 px-4">
                    <Link
                      to={`/admin/builders/${b.id}`}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                    >
                      Review
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
