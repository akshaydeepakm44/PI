import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Building2, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { builderApi } from '../../services/api';
import { Badge } from '../../components/common/Badge';

export const BuilderProfilePage: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const { data } = useQuery({
    queryKey: ['builder-application-status'],
    queryFn: () => builderApi.getApplicationStatus(),
  });

  const app = data?.application;
  const status = data?.builder_status || user?.builder_status || 'approved';

  return (
    <div className="max-w-2xl space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">{app?.company_name || user?.full_name}</h1>
              <p className="text-xs text-slate-500">{user?.email}</p>
            </div>
          </div>
          <Badge variant={status === 'approved' ? 'verified' : status === 'pending' ? 'warn' : 'danger'}>
            {String(status).toUpperCase()}
          </Badge>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Applicant Name</dt>
            <dd className="font-medium text-slate-900 mt-0.5">{user?.full_name}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Phone</dt>
            <dd className="font-medium text-slate-900 mt-0.5">{user?.phone || app?.authorized_rep_phone || 'Not provided'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">GSTIN / CIN</dt>
            <dd className="font-medium text-slate-900 mt-0.5">{app?.gstin_cin || 'Not provided'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">RERA Registration</dt>
            <dd className="font-medium text-slate-900 mt-0.5">{app?.rera_registration || 'Not provided'}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-slate-500">Company Address</dt>
            <dd className="font-medium text-slate-900 mt-0.5">{app?.address || 'Not provided'}</dd>
          </div>
        </dl>

        <div className="pt-4 border-t border-slate-100 flex justify-end">
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/');
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-sm font-semibold"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
};
