import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { adminApi, propertyApi } from '../../services/api';
import { Eye, Trash2 } from 'lucide-react';
import { Badge } from '../../components/common/Badge';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';

export const AdminListingsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [cityFilter, setCityFilter] = useState('all');

  const { data: properties = [], isLoading } = useQuery({
    queryKey: ['admin-properties'],
    queryFn: () => adminApi.getProperties(),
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

  const cities = Array.from(new Set(properties.map((p: any) => p.city).filter(Boolean))).sort() as string[];
  const filtered = properties.filter((p: any) => {
    const q = searchTerm.trim().toLowerCase();
    const matchSearch =
      !q ||
      (p.name || '').toLowerCase().includes(q) ||
      (p.seller_name || '').toLowerCase().includes(q) ||
      (p.locality || '').toLowerCase().includes(q) ||
      (p.rera_number || '').toLowerCase().includes(q);
    const matchStatus = statusFilter === 'all' || p.status === statusFilter;
    const matchCity = cityFilter === 'all' || p.city === cityFilter;
    return matchSearch && matchStatus && matchCity;
  });

  if (isLoading) {
    return <LoadingSpinner message="Loading listed properties..." />;
  }

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-lg border border-brand-border space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">Listed Properties</h1>
            <p className="text-xs text-slate-500 mt-1">
              View all properties on the platform and delete listings if needed.
            </p>
          </div>
          <div
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold self-start sm:self-auto"
            data-testid="admin-listings-count-badge"
          >
            <span>Total properties</span>
            <span className="px-1.5 py-0.5 rounded-full bg-slate-800 text-white text-[10px] font-mono">
              {properties.length}
            </span>
          </div>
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
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white"
          >
            <option value="all">All Statuses</option>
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
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-slate-500">
                    No listings match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((p: any) => (
                  <tr key={p.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4 font-semibold text-slate-900">
                      <div className="flex items-center gap-2">
                        <Link to={`/properties/${p.id}`} className="hover:text-blue-700">
                          {p.name}
                        </Link>
                        {p.is_demo && (
                          <Badge variant="demo" className="text-[9px]">
                            Demo
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{p.seller_name}</td>
                    <td className="py-3 px-4 text-slate-600">{p.locality}</td>
                    <td className="py-3 px-4 font-mono font-medium text-slate-900">
                      {p.asking_price || 'Not provided'}
                    </td>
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
                        {p.status === 'published' ? 'Live' : p.status}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600">{p.views_count}</td>
                    <td className="py-3 px-4 text-right space-x-3">
                      <Link
                        to={`/properties/${p.id}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                      >
                        <Eye size={12} />
                        <span>View</span>
                      </Link>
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
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
