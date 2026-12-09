import React from 'react';
import { useNavigate } from 'react-router-dom';
import { User, Mail, Phone, Shield, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Badge } from '../../components/common/Badge';

export const CustomerProfilePage: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="max-w-[1184px] mx-auto px-6 sm:px-10 py-8">
      <div className="max-w-2xl bg-[#ffffff] rounded-[12px] border border-[#e6e6e6] p-6 sm:p-8 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-[#111111] text-[#fcfcfc] flex items-center justify-center font-heading text-lg">
              {(user?.full_name || 'C')[0].toUpperCase()}
            </div>
            <div>
              <h1 className="text-2xl font-heading font-normal text-[#111111]">{user?.full_name || 'Customer'}</h1>
              <p className="text-xs text-[#666666]">Customer Account</p>
            </div>
          </div>
          <Badge variant="verified">Active</Badge>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100 text-sm">
          <div>
            <dt className="text-xs text-slate-500 flex items-center gap-1">
              <Mail className="w-3.5 h-3.5" /> Email
            </dt>
            <dd className="font-medium text-slate-900 mt-0.5">{user?.email || 'Not provided'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 flex items-center gap-1">
              <Phone className="w-3.5 h-3.5" /> Mobile Number
            </dt>
            <dd className="font-medium text-slate-900 mt-0.5">{user?.phone || 'Not provided'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 flex items-center gap-1">
              <User className="w-3.5 h-3.5" /> Role
            </dt>
            <dd className="font-medium text-slate-900 mt-0.5 capitalize">{user?.role || 'buyer'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 flex items-center gap-1">
              <Shield className="w-3.5 h-3.5" /> Member Since
            </dt>
            <dd className="font-medium text-slate-900 mt-0.5">
              {user?.created_at ? new Date(user.created_at).toLocaleDateString() : '—'}
            </dd>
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
