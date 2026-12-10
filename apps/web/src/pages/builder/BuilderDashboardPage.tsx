import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Building2, PlusCircle, FileText, Eye, Clock, CheckCircle2 } from 'lucide-react';
import { builderApi } from '../../services/api';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Badge } from '../../components/common/Badge';

export const BuilderDashboardPage: React.FC = () => {
  const { data: stats, isLoading } = useQuery({
    queryKey: ['builder-dashboard'],
    queryFn: () => builderApi.getDashboard(),
  });

  const { data: props = [] } = useQuery({
    queryKey: ['builder-properties'],
    queryFn: () => builderApi.getProperties(),
  });

  if (isLoading) return <LoadingSpinner message="Loading builder dashboard..." />;

  const approved = !stats?.builder_status || stats.builder_status === 'approved';

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900">Builder Dashboard</h1>
            <Badge variant={approved ? 'verified' : 'warn'}>{String(stats?.builder_status || 'approved').toUpperCase()}</Badge>
          </div>
          <p className="text-sm text-slate-500 mt-1">Manage your property submissions, documents, and buyer enquiries.</p>
        </div>
        {approved ? (
          <Link
            to="/builder/properties/create"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#10261a] text-white text-sm font-semibold hover:bg-[#193b28]"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Create Listing</span>
          </Link>
        ) : (
          <Link
            to="/builder/application-status"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-600 text-white text-sm font-semibold"
          >
            <Clock className="w-4 h-4" />
            <span>Check Approval Status</span>
          </Link>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <span className="text-xs font-semibold text-slate-500 uppercase">Total Properties</span>
          <p className="text-2xl font-bold text-slate-900 mt-1">{stats?.total_properties ?? 0}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <span className="text-xs font-semibold text-slate-500 uppercase">Drafts</span>
          <p className="text-2xl font-bold text-slate-700 mt-1">{stats?.draft_properties ?? 0}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <span className="text-xs font-semibold text-slate-500 uppercase">Pending Review</span>
          <p className="text-2xl font-bold text-amber-700 mt-1">{stats?.pending_review_properties ?? 0}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <span className="text-xs font-semibold text-slate-500 uppercase">Published</span>
          <p className="text-2xl font-bold text-emerald-700 mt-1">{stats?.published_properties ?? 0}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <span className="text-xs font-semibold text-slate-500 uppercase">Rejected / Suspended</span>
          <p className="text-2xl font-bold text-rose-700 mt-1">{stats?.rejected_or_suspended_properties ?? 0}</p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">Your Listings</h2>
          <Link to="/builder/properties" className="text-xs font-semibold text-emerald-800 hover:underline">
            Manage all
          </Link>
        </div>
        {props.length === 0 ? (
          <p className="text-sm text-slate-500 py-4">No property listings created yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="py-2 pr-4">Property</th>
                  <th className="py-2 pr-4">Locality</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Views</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {props.slice(0, 6).map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 pr-4 font-semibold text-slate-900">{p.name}</td>
                    <td className="py-3 pr-4 text-slate-600">{p.locality}, {p.city}</td>
                    <td className="py-3 pr-4">
                      <Badge variant={p.status === 'published' ? 'published' : p.status === 'pending_review' ? 'info' : p.status === 'suspended' ? 'suspended' : 'draft'}>
                        {p.status === 'published' ? 'Live' : p.status === 'pending_review' ? 'Pending review' : p.status}
                      </Badge>
                    </td>
                    <td className="py-3 pr-4 text-slate-600 inline-flex items-center gap-1">
                      <Eye className="w-3.5 h-3.5" /> {p.views_count || 0}
                    </td>
                    <td className="py-3 space-x-3 text-xs font-semibold">
                      <Link to={`/builder/properties/${p.id}/edit`} className="text-emerald-800 hover:underline">
                        Edit
                      </Link>
                      <Link
                        to={p.status === 'published' ? `/properties/${p.id}` : `/properties/${p.id}?preview=draft`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100"
                      >
                        <Eye className="w-3 h-3" />
                        <span>{p.status === 'published' ? 'View Live' : 'Preview'}</span>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Link to="/builder/documents" className="bg-white rounded-xl border border-slate-200 p-5 flex items-center gap-3 hover:border-slate-300">
          <FileText className="w-6 h-6 text-slate-700" />
          <div>
            <p className="text-sm font-bold text-slate-900">Documents Vault</p>
            <p className="text-xs text-slate-500">Review uploaded RERA, brochure, and property PDFs.</p>
          </div>
        </Link>
        <Link to="/builder/application-status" className="bg-white rounded-xl border border-slate-200 p-5 flex items-center gap-3 hover:border-slate-300">
          <CheckCircle2 className="w-6 h-6 text-emerald-700" />
          <div>
            <p className="text-sm font-bold text-slate-900">Verification & Status</p>
            <p className="text-xs text-slate-500">View company approval details and admin notes.</p>
          </div>
        </Link>
      </div>
    </div>
  );
};
