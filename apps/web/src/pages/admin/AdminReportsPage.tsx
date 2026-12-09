import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { adminApi } from '../../services/api';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';

export const AdminReportsPage: React.FC = () => {
  const { data: stats, isLoading } = useQuery({
    queryKey: ['admin-reports-stats'],
    queryFn: () => adminApi.getDashboard(),
  });

  if (isLoading) return <LoadingSpinner message="Loading platform reports..." />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Reports &amp; Analytics</h1>
        <p className="text-sm text-slate-500">Database-backed summary of onboarding and listing moderation activity.</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2 text-sm">
          <h2 className="font-bold text-slate-900">Builder Onboarding</h2>
          <p className="text-slate-600">Total Builders: <strong>{stats?.total_builders ?? 0}</strong></p>
          <p className="text-amber-700">Pending Review: <strong>{stats?.pending_builder_applications ?? 0}</strong></p>
          <p className="text-emerald-700">Approved: <strong>{stats?.approved_builders ?? 0}</strong></p>
          <p className="text-rose-700">Rejected / Suspended: <strong>{stats?.rejected_suspended_builders ?? 0}</strong></p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2 text-sm">
          <h2 className="font-bold text-slate-900">Property Moderation</h2>
          <p className="text-slate-600">Total Properties: <strong>{stats?.total_properties ?? 0}</strong></p>
          <p className="text-emerald-700">Published: <strong>{stats?.published_properties ?? 0}</strong></p>
          <p className="text-amber-700">Pending Approval: <strong>{stats?.pending_property_reviews ?? 0}</strong></p>
          <p className="text-rose-700">Rejected / Suspended: <strong>{stats?.rejected_properties ?? 0}</strong></p>
        </div>
      </div>
    </div>
  );
};
