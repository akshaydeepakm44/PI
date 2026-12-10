import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { User, Mail, Phone, Shield, LogOut, Save, CheckCircle2, AlertCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authApi } from '../../services/api';
import { Badge } from '../../components/common/Badge';

export const CustomerProfilePage: React.FC = () => {
  const { user, refreshUser, logout } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.full_name) setFullName(user.full_name);
  }, [user?.full_name]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    try {
      await authApi.updateMe(fullName.trim());
      await refreshUser();
      setNotice('Account details updated.');
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Could not update account details.');
    } finally {
      setSaving(false);
    }
  };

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

        {notice && (
          <div className="p-3 rounded-lg bg-[#eaf5ee] border border-[#bfddc9] text-[#10261a] text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#1e6b3a] shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4 pt-4 border-t border-slate-100">
          <div>
            <label htmlFor="customer-full-name" className="text-xs font-semibold text-slate-700 block mb-1">
              Full Name
            </label>
            <input
              id="customer-full-name"
              type="text"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 bg-white"
            />
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500 flex items-center gap-1">
                <Mail className="w-3.5 h-3.5" /> Email (read-only)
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

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/');
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-sm font-semibold cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#111111] hover:bg-[#2a2a2a] text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
