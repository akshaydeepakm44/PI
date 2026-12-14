import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Building2, Lock, AlertCircle, ArrowRight, ArrowLeft } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { GoogleSignInButton } from '../../components/auth/GoogleSignInButton';

export const BuilderLoginPage: React.FC = () => {
  const { login, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const navState = location.state as { from?: { pathname?: string; search?: string }; sessionExpired?: boolean } | null;
  const expiredNotice = (() => {
    try {
      const msg = sessionStorage.getItem('hiin_session_expired_msg');
      if (msg) sessionStorage.removeItem('hiin_session_expired_msg');
      if (navState?.sessionExpired) return 'Your session expired, please sign in again';
      if (navState?.from && msg) return msg;
      return null;
    } catch {
      return navState?.sessionExpired ? 'Your session expired, please sign in again' : null;
    }
  })();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(expiredNotice);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await login(email, password, 'builder');
      if (user.role !== 'seller') {
        logout();
        setError('This account is not a Builder account. Please sign in through the Customer or Admin portal.');
        return;
      }
      if (navState?.from?.pathname) {
        navigate(`${navState.from.pathname}${navState.from.search || ''}`, { replace: true });
        return;
      }
      if (user.builder_status && user.builder_status !== 'approved') {
        navigate('/builder/application-status');
      } else {
        navigate('/builder/dashboard');
      }
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Invalid email or password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-140px)] flex items-center justify-center bg-[#fcfcfc] px-4 py-12">
      <div className="w-full max-w-md bg-[#ffffff] rounded-[16px] border border-[#e6e6e6] shadow-xs p-8 space-y-6">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#666666] hover:text-[#111111] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </Link>
          <span className="font-heading text-sm text-[#111111]">PORTAL</span>
        </div>

        <div className="text-center space-y-1">
          <div className="w-11 h-11 rounded-xl bg-[#111111] text-[#fcfcfc] flex items-center justify-center mx-auto mb-3">
            <Building2 className="w-5 h-5" />
          </div>
          <h1 className="text-2xl font-heading font-normal text-[#111111]">Builder Sign In</h1>
          <p className="text-sm text-[#666666]">Sign in to check your approval status or manage property listings.</p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm flex items-start gap-2">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Official Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="builder@company.com"
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Lock className="w-4 h-4" />
            <span>{loading ? 'Signing in...' : 'Sign In as Builder'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <GoogleSignInButton portal="builder" onError={setError} />

        <div className="pt-4 border-t border-slate-100 text-center text-xs text-slate-600 space-y-1">
          <p>
            New builder?{' '}
            <Link to="/builder/register" className="text-emerald-800 font-semibold hover:underline">
              Submit Builder Application
            </Link>
          </p>
          <p>
            Looking to buy a home?{' '}
            <Link to="/customer/login" className="text-slate-800 font-semibold hover:underline">
              Customer Sign In
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};
