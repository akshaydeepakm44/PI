import React from 'react';
import { Link } from 'react-router-dom';

export const PrivacyPolicyPage: React.FC = () => {
  return (
    <div className="max-w-3xl mx-auto px-6 py-12 space-y-6 text-slate-800">
      <div>
        <Link to="/" className="text-xs font-medium text-slate-500 hover:text-slate-900">
          ← Back to Home
        </Link>
        <h1 className="text-3xl font-heading font-bold text-slate-900 mt-3">Privacy Policy</h1>
        <p className="text-xs text-slate-500 mt-1">Last updated: December 10, 2026 · HI IN Property Intelligence</p>
      </div>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-slate-900">1. Information We Collect</h2>
        <p>
          When you register or sign in to HI IN Property Intelligence (including via email/password or Google Sign-In),
          we collect your name, email address, and account role (Customer or Builder), along with any property details,
          enquiries, or documents you choose to submit.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-slate-900">2. How We Use Information</h2>
        <p>
          We use your information strictly to authenticate your account, display saved properties and enquiries,
          review builder submissions, and provide location and property intelligence tools. We do not sell your
          personal data to third parties.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-slate-900">3. Google Sign-In Data</h2>
        <p>
          If you choose Continue with Google, we request only your basic profile information (name, email address, and
          verified status) to create or sign in to your account.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-slate-900">4. Data Security &amp; Contact</h2>
        <p>
          Access to private dashboards, draft listings, and uploaded documents is restricted by authenticated role-based
          controls. For privacy or data deletion requests, contact{' '}
          <a href="mailto:akshay.m@datai2i.com" className="underline text-emerald-800">
            akshay.m@datai2i.com
          </a>.
        </p>
      </section>
    </div>
  );
};
