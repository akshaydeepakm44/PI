import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Shield, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Badge } from '../../components/common/Badge';

export const AdminSettingsPage: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="max-w-2xl space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Shield className="w-7 h-7 text-amber-600" />
            <div>
              <h1 className="text-xl font-bold text-slate-900">Admin Settings</h1>
              <p className="text-xs text-slate-500">{user?.email}</p>
            </div>
          </div>
          <Badge variant="verified">Administrator</Badge>
        </div>
        <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
          <p><strong>Signed in as:</strong> {user?.full_name}</p>
          <p><strong>Email / OTP Verification Providers:</strong> Not configured in environment (SMTP/SMS pending).</p>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/admin/login');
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
