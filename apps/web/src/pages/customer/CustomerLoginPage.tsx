import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { User, Lock, AlertCircle, ArrowRight, ArrowLeft } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authApi } from '../../services/api';
import { GoogleSignInButton } from '../../components/auth/GoogleSignInButton';

export const CustomerLoginPage: React.FC = () => {
  const { login, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const navState = location.state as { from?: { pathname?: string; search?: string }; sessionExpired?: boolean } | null;
  const redirectedFrom = navState?.from?.pathname;
  const expiredNotice =
    navState?.sessionExpired
      ? 'Your session expired, please sign in again'
      : (() => {
          try {
            const msg = sessionStorage.getItem('hiin_session_expired_msg');
            if (msg) sessionStorage.removeItem('hiin_session_expired_msg');
            return msg;
          } catch {
            return null;
          }
        })();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(expiredNotice);
  const [loading, setLoading] = useState(false);

  const [showForgot, setShowForgot] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMsg, setForgotMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await login(email, password);
      if (navState?.from?.pathname) {
        navigate(`${navState.from.pathname}${navState.from.search || ''}`, { replace: true });
        return;
      }
      if (user.role === 'admin') {
        navigate('/admin/dashboard');
      } else if (user.role === 'seller') {
        if (user.builder_status && user.builder_status !== 'approved') {
          navigate('/builder/application-status');
        } else {
          navigate('/builder/dashboard');
        }
      } else {
        navigate('/customer/dashboard');
      }
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Invalid email or password.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotMsg(null);
    try {
      await authApi.forgotPassword(forgotEmail);
    } catch (err: any) {
      setForgotMsg(err?.response?.data?.detail || 'Password reset email delivery is not configured.');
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
            <User className="w-5 h-5" />
          </div>
          <h1 className="text-2xl font-heading font-normal text-[#111111]">Customer Sign In</h1>
          <p className="text-sm text-[#666666]">Access saved properties, enquiries, and location intelligence.</p>
        </div>

        {redirectedFrom && !error && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium">
            Please sign in to view full property details and access portal tools.
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm flex items-start gap-2">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-800"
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
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-800"
            />
          </div>

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => setShowForgot((v) => !v)}
              className="text-emerald-800 hover:underline font-medium"
            >
              Forgot password?
            </button>
            <button
              type="button"
              onClick={() => logout()}
              className="text-slate-500 hover:text-slate-800"
            >
              Clear saved session
            </button>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-lg bg-[#10261a] hover:bg-[#193b28] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            <Lock className="w-4 h-4" />
            <span>{loading ? 'Signing in...' : 'Sign In'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <GoogleSignInButton portal="customer" onError={setError} />

        {showForgot && (
          <form onSubmit={handleForgot} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <p className="text-xs font-semibold text-slate-800">Reset Password</p>
            <input
              type="email"
              required
              value={forgotEmail}
              onChange={(e) => setForgotEmail(e.target.value)}
              placeholder="Enter registered email"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
            />
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold">
              Request Reset
            </button>
            {forgotMsg && <p className="text-xs text-amber-800">{forgotMsg}</p>}
          </form>
        )}

        <div className="pt-4 border-t border-slate-100 text-center text-xs text-slate-600 space-y-1">
          <p>
            New customer?{' '}
            <Link to="/customer/register" className="text-emerald-800 font-semibold hover:underline">
              Register as Customer
            </Link>
          </p>
          <p>
            Are you a builder?{' '}
            <Link to="/builder/login" className="text-slate-800 font-semibold hover:underline">
              Builder Sign In
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};
