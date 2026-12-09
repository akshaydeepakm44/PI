import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, AlertCircle, ArrowLeft } from 'lucide-react';
import { authApi } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { GoogleSignInButton } from '../../components/auth/GoogleSignInButton';

export const BuilderRegisterPage: React.FC = () => {
  const { setSession } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [website, setWebsite] = useState('');
  const [address, setAddress] = useState('');
  const [gstinCin, setGstinCin] = useState('');
  const [reraRegistration, setReraRegistration] = useState('');
  const [repName, setRepName] = useState('');
  const [repPhone, setRepPhone] = useState('');
  const [docNote, setDocNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const docs = docNote.trim() ? [{ name: docNote.trim(), url: '' }] : [];
      const res = await authApi.builderRegister({
        full_name: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
        company_name: companyName.trim(),
        website: website.trim() || undefined,
        address: address.trim(),
        gstin_cin: gstinCin.trim() || undefined,
        rera_registration: reraRegistration.trim() || undefined,
        authorized_rep_name: (repName.trim() || fullName.trim()),
        authorized_rep_phone: (repPhone.trim() || phone.trim()),
        documents: docs,
      });
      setSession(res.access_token, res.user);
      navigate('/builder/application-status');
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Builder registration failed. Please check all required fields.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-140px)] flex items-center justify-center bg-[#fcfcfc] px-4 py-10">
      <div className="w-full max-w-2xl bg-[#ffffff] rounded-[16px] border border-[#e6e6e6] shadow-xs p-8 space-y-6">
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

        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#1e6b3a]">
            <Building2 className="w-4 h-4" /> Builder Onboarding
          </div>
          <h1 className="text-2xl font-heading font-normal text-[#111111]">Register as a Builder</h1>
          <p className="text-sm text-[#666666]">
            All builder applications are reviewed by platform administrators before listing creation is enabled.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm flex items-start gap-2">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Applicant Full Name *</label>
              <input
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Official Email *</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mobile Number *</label>
              <input
                type="tel"
                required
                minLength={7}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Password *</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          <hr className="border-slate-100" />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Company / Builder Name *</label>
              <input
                type="text"
                required
                minLength={2}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Company Website (Optional)</label>
              <input
                type="text"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://company.com"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Registered Company Address *</label>
              <textarea
                required
                minLength={4}
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">GSTIN / CIN</label>
              <input
                type="text"
                value={gstinCin}
                onChange={(e) => setGstinCin(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">RERA Registration</label>
              <input
                type="text"
                value={reraRegistration}
                onChange={(e) => setReraRegistration(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Authorised Representative Name *</label>
              <input
                type="text"
                required
                minLength={2}
                value={repName}
                onChange={(e) => setRepName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Authorised Representative Phone *</label>
              <input
                type="tel"
                required
                minLength={7}
                value={repPhone}
                onChange={(e) => setRepPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Supporting Document Reference (Optional — additional PDFs can be uploaded on Application Status)
              </label>
              <input
                type="text"
                value={docNote}
                onChange={(e) => setDocNote(e.target.value)}
                placeholder="e.g. RERA Certificate No / Incorporation Certificate"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-lg bg-[#10261a] hover:bg-[#193b28] text-white text-sm font-semibold disabled:opacity-60"
          >
            {loading ? 'Submitting Application...' : 'Submit Builder Application'}
          </button>
        </form>

        <GoogleSignInButton portal="builder" onError={setError} />

        <div className="pt-3 border-t border-slate-100 text-center text-xs text-slate-600">
          Already applied?{' '}
          <Link to="/builder/login" className="text-emerald-800 font-semibold hover:underline">
            Builder Sign In
          </Link>
        </div>
      </div>
    </div>
  );
};
