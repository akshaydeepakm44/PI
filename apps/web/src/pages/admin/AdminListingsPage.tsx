import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { adminApi, propertyApi } from '../../services/api';
import { Building2, ShieldAlert, CheckCircle, Eye, AlertCircle, X, Trash2 } from 'lucide-react';
import { Badge } from '../../components/common/Badge';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';

export const AdminListingsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [modalProperty, setModalProperty] = useState<any>(null);
  const [targetStatus, setTargetStatus] = useState<string>('suspended');
  const [reason, setReason] = useState<string>('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [missingFields, setMissingFields] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending_review');
  const [cityFilter, setCityFilter] = useState('all');

  const { data: properties = [], isLoading } = useQuery({
    queryKey: ['admin-properties'],
    queryFn: () => adminApi.getProperties()
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status, reason }: { id: number; status: string; reason: string }) =>
      adminApi.updateListingStatus(id, status, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-properties'] });
      queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard-stats'] });
      queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] });
      setModalProperty(null);
      setReason('');
      setModalError(null);
      setMissingFields([]);
    },
    onError: (err: any) => {
      const detail = err?.response?.data?.detail;
      if (typeof detail === 'string') {
        setMissingFields([]);
        setModalError(detail);
      } else if (detail?.message) {
        const missList = Array.isArray(detail.missing)
          ? detail.missing.map((m: any) => String(m.label || m.key || m))
          : [];
        setMissingFields(missList);
        const miss = missList.length > 0 ? ` Missing: ${missList.join(', ')}` : '';
        setModalError(`${detail.message}${miss}`);
      } else {
        setMissingFields([]);
        setModalError('Failed to update listing status.');
      }
    }
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => propertyApi.deleteProperty(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-properties'] });
      queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard-stats'] });
      queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] });
    },
  });

  const handleOpenModal = (prop: any, newStatus: string) => {
    setModalProperty(prop);
    setTargetStatus(newStatus);
    setModalError(null);
    setMissingFields([]);
    const defaultReasons: Record<string, string> = {
      published: 'Approved after verification.',
      rejected: 'Listing rejected due to incomplete or inaccurate details.',
      suspended: 'Suspicious pricing or incomplete documentation.',
      archived: 'Archived by administrator.',
    };
    setReason(defaultReasons[newStatus] || '');
  };

  if (isLoading) {
    return <LoadingSpinner message="Loading all platform properties..." />;
  }

  const pendingCount = properties.filter((p) => p.status === 'pending_review').length;
  const cities = Array.from(new Set(properties.map((p) => p.city).filter(Boolean)));
  const filtered = properties.filter((p) => {
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    if (cityFilter !== 'all' && p.city !== cityFilter) return false;
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      const hit =
        p.name?.toLowerCase().includes(q) ||
        p.seller_name?.toLowerCase().includes(q) ||
        (p.rera_number || '').toLowerCase().includes(q) ||
        p.locality?.toLowerCase().includes(q);
      if (!hit) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Header + Filters */}
      <div className="bg-white p-6 rounded-lg border border-brand-border space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">Listings Moderation & Hygiene</h1>
            <p className="text-xs text-slate-500 mt-1">
              Review submitted listings, approve for publication, or reject/suspend/archive with audit documentation.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter('pending_review')}
            data-testid="admin-pending-count-badge"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-xs font-semibold self-start sm:self-auto cursor-pointer"
          >
            <span>Pending review</span>
            <span className="px-1.5 py-0.5 rounded-full bg-amber-800 text-white text-[10px] font-mono">
              {pendingCount}
            </span>
          </button>
        </div>
        <div className="flex flex-wrap gap-3 text-xs">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search property, builder, locality, or RERA..."
            className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-slate-300"
          />
          <select
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white"
          >
            <option value="all">All Cities</option>
            {cities.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white"
          >
            <option value="all">All Statuses</option>
            <option value="pending_review">Pending Review</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="rejected">Rejected</option>
            <option value="suspended">Suspended</option>
            <option value="archived">Archived</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-lg border border-brand-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-brand-border uppercase font-mono text-[10px]">
              <tr>
                <th className="py-3 px-4">Property</th>
                <th className="py-3 px-4">Seller / Builder</th>
                <th className="py-3 px-4">Locality</th>
                <th className="py-3 px-4">Price</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Views</th>
                <th className="py-3 px-4 text-right">Moderation Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-slate-500 space-y-3">
                    <p>No listings match the current filter.</p>
                    {statusFilter !== 'all' && properties.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setStatusFilter('all')}
                        className="px-3.5 py-1.5 rounded-lg bg-[#10261a] text-white text-xs font-semibold cursor-pointer"
                      >
                        View All Listings ({properties.length})
                      </button>
                    )}
                  </td>
                </tr>
              ) : filtered.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/60">
                  <td className="py-3 px-4 font-semibold text-slate-900">
                    <div className="flex items-center gap-2">
                      <Link to={`/properties/${p.id}`} className="hover:text-blue-700">
                        {p.name}
                      </Link>
                      {p.is_demo && <Badge variant="demo" className="text-[9px]">Demo</Badge>}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-600">{p.seller_name}</td>
                  <td className="py-3 px-4 text-slate-600">{p.locality}</td>
                  <td className="py-3 px-4 font-mono font-medium text-slate-900">{p.asking_price}</td>
                  <td className="py-3 px-4">
                    <Badge
                      variant={
                        p.status === 'published'
                          ? 'published'
                          : p.status === 'suspended'
                          ? 'suspended'
                          : 'draft'
                      }
                      className="capitalize"
                    >
                      {p.status}
                    </Badge>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-600">{p.views_count}</td>
                  <td className="py-3 px-4 text-right space-x-2">
                    <Link
                      to={`/properties/${p.id}`}
                      className="text-xs font-semibold text-blue-600 hover:underline"
                    >
                      View
                    </Link>
                    {p.status !== 'published' && (
                      <button
                        onClick={() => handleOpenModal(p, 'published')}
                        className="text-xs font-semibold text-emerald-600 hover:text-emerald-800 underline"
                      >
                        Approve
                      </button>
                    )}
                    {p.status !== 'rejected' && (
                      <button
                        onClick={() => handleOpenModal(p, 'rejected')}
                        className="text-xs font-semibold text-amber-700 hover:text-amber-900 underline"
                      >
                        Reject
                      </button>
                    )}
                    {p.status !== 'suspended' && (
                      <button
                        onClick={() => handleOpenModal(p, 'suspended')}
                        className="text-xs font-semibold text-rose-600 hover:text-rose-800 underline"
                      >
                        Suspend
                      </button>
                    )}
                    {p.status !== 'archived' && (
                      <button
                        onClick={() => handleOpenModal(p, 'archived')}
                        className="text-xs font-semibold text-slate-500 hover:text-slate-800 underline"
                      >
                        Archive
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(`Permanently delete "${p.name}"? This cannot be undone.`)) {
                          deleteMutation.mutate(p.id);
                        }
                      }}
                      disabled={deleteMutation.isPending}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:text-rose-900 underline cursor-pointer disabled:opacity-50"
                      title="Delete listing permanently"
                    >
                      <Trash2 size={12} />
                      <span>Delete</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Moderation Status Change Modal */}
      {modalProperty && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg border border-brand-border p-6 max-w-md w-full shadow-xl text-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 capitalize">
                  {targetStatus === 'published' ? 'Approve Listing' : `${targetStatus} Listing`}
                </h3>
                <span className="text-slate-500 text-[11px]">{modalProperty.name}</span>
              </div>
              <button onClick={() => setModalProperty(null)} className="text-slate-400 hover:text-black">
                <X size={16} />
              </button>
            </div>

            {modalError && (
              <div className="p-3 rounded bg-rose-50 border border-rose-200 text-rose-700 text-xs space-y-2">
                <p>{modalError}</p>
                {missingFields.length > 0 && targetStatus === 'published' && (
                  <button
                    type="button"
                    disabled={statusMutation.isPending}
                    onClick={() =>
                      statusMutation.mutate({
                        id: modalProperty.id,
                        status: 'rejected',
                        reason: `Please complete the missing required fields before re-submitting: ${missingFields.join(', ')}`,
                      })
                    }
                    className="px-3 py-1.5 rounded bg-amber-700 hover:bg-amber-800 text-white font-semibold text-[11px] cursor-pointer disabled:opacity-60"
                  >
                    Send Missing Fields Review to Builder
                  </button>
                )}
              </div>
            )}

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Audit Reason / Justification *</label>
              <textarea
                rows={3}
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded text-xs"
              />
              <span className="text-[10px] text-slate-400 mt-1 block">
                This rationale will be recorded permanently in the platform audit log.
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setModalProperty(null)}
                className="px-3 py-1.5 text-slate-600 font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!reason.trim() || statusMutation.isPending}
                onClick={() =>
                  statusMutation.mutate({
                    id: modalProperty.id,
                    status: targetStatus,
                    reason: reason.trim()
                  })
                }
                className={`px-4 py-2 text-white font-semibold rounded text-xs transition-colors ${
                  targetStatus === 'suspended'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {statusMutation.isPending
                  ? 'Processing...'
                  : `Confirm ${targetStatus === 'suspended' ? 'Suspension' : 'Approval'}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
