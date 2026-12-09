import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Users, Building2, Clock, CheckCircle2, XCircle, ShieldAlert, ArrowRight } from 'lucide-react';
import { adminApi } from '../../services/api';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Badge } from '../../components/common/Badge';

export const AdminDashboardPage: React.FC = () => {
  const { data: stats, isLoading } = useQuery({
    queryKey: ['admin-dashboard-stats'],
    queryFn: () => adminApi.getDashboard(),
    refetchInterval: 20000,
  });

  const { data: pendingBuilders = [] } = useQuery({
    queryKey: ['admin-pending-builders'],
    queryFn: () => adminApi.getPendingBuilders(),
    refetchInterval: 20000,
  });

  const { data: auditLogs = [] } = useQuery({
    queryKey: ['admin-audit-preview'],
    queryFn: () => adminApi.getAuditLogs(),
  });

  if (isLoading) return <LoadingSpinner message="Loading admin dashboard..." />;

  const kpis = [
    { label: 'Total Customers', value: stats?.total_customers ?? 0, icon: Users, color: 'text-slate-700' },
    { label: 'Total Builders', value: stats?.total_builders ?? 0, icon: Building2, color: 'text-slate-700' },
    { label: 'Pending Builders', value: stats?.pending_builder_applications ?? 0, icon: Clock, color: 'text-amber-700' },
    { label: 'Approved Builders', value: stats?.approved_builders ?? 0, icon: CheckCircle2, color: 'text-emerald-700' },
    { label: 'Rejected / Suspended Builders', value: stats?.rejected_suspended_builders ?? 0, icon: XCircle, color: 'text-rose-700' },
    { label: 'Total Properties', value: stats?.total_properties ?? 0, icon: Building2, color: 'text-slate-700' },
    { label: 'Published Properties', value: stats?.published_properties ?? 0, icon: CheckCircle2, color: 'text-emerald-700' },
    { label: 'Pending Property Reviews', value: stats?.pending_property_reviews ?? 0, icon: ShieldAlert, color: 'text-amber-700' },
    { label: 'Rejected / Suspended Listings', value: stats?.rejected_properties ?? 0, icon: XCircle, color: 'text-rose-700' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Admin Overview Dashboard</h1>
          <p className="text-sm text-slate-500">Live platform counts across customers, builders, and property approvals.</p>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/admin/builders" className="px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold">
            Builder Applications ({stats?.pending_builder_applications ?? 0})
          </Link>
          <Link to="/admin/properties" className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold">
            Listing Approvals ({stats?.pending_property_reviews ?? 0})
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-500 uppercase">{k.label}</span>
                <Icon className={`w-4 h-4 ${k.color}`} />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2">{k.value}</p>
            </div>
          );
        })}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">Pending Builder Applications</h2>
          <Link to="/admin/builders" className="text-xs font-semibold text-emerald-800 inline-flex items-center gap-1 hover:underline">
            <span>Manage all</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        {pendingBuilders.length === 0 ? (
          <p className="text-sm text-slate-500">No pending builder applications right now.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {pendingBuilders.slice(0, 5).map((b: any) => (
              <div key={b.id} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{b.company_name}</p>
                  <p className="text-xs text-slate-500">
                    {b.applicant_name} ({b.applicant_email}) • RERA: {b.rera_registration || 'N/A'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="warn">Pending</Badge>
                  <Link
                    to={`/admin/builders/${b.id}`}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                  >
                    Review
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">Recent Audit Activity</h2>
          <Link to="/admin/audit-log" className="text-xs font-semibold text-emerald-800 hover:underline">
            Full Audit Log
          </Link>
        </div>
        {auditLogs.length === 0 ? (
          <p className="text-sm text-slate-500">No audit entries yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {auditLogs.slice(0, 6).map((log) => (
              <div key={log.id} className="py-2 flex items-center justify-between gap-4">
                <div>
                  <span className="font-semibold text-slate-900">{log.action}</span>{' '}
                  <span className="text-slate-600">— {log.details}</span>
                </div>
                <span className="text-slate-400 shrink-0">{new Date(log.created_at).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
