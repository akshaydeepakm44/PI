import React from 'react';
import { Link } from 'react-router-dom';

export const TermsOfServicePage: React.FC = () => {
  return (
    <div className="max-w-3xl mx-auto px-6 py-12 space-y-6 text-slate-800">
      <div>
        <Link to="/" className="text-xs font-medium text-slate-500 hover:text-slate-900">
          ← Back to Home
        </Link>
        <h1 className="text-3xl font-heading font-bold text-slate-900 mt-3">Terms of Service</h1>
        <p className="text-xs text-slate-500 mt-1">Last updated: December 10, 2026 · HI IN Property Intelligence</p>
      </div>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-slate-900">1. Platform Usage</h2>
        <p>
          By accessing HI IN Property Intelligence, you agree to use the platform solely for lawful property discovery,
          evaluation, and verified builder listing management.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-slate-900">2. Builder Listings &amp; Verification</h2>
        <p>
          Builders are responsible for the accuracy of all project specifications, pricing, RERA identifiers, and uploaded
          documents. Submitted listings remain in review until approved by a platform administrator before appearing
          publicly.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-slate-900">3. Informational Nature of Intelligence</h2>
        <p>
          Location metrics, commute estimates, and AI-assisted summaries are provided for informational purposes only and
          do not constitute legal, financial, or real-estate brokerage advice. Always verify official RERA records before
          transacting.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-slate-900">4. Contact</h2>
        <p>
          Questions about these Terms may be directed to{' '}
          <a href="mailto:akshay.m@datai2i.com" className="underline text-emerald-800">
            akshay.m@datai2i.com
          </a>.
        </p>
      </section>
    </div>
  );
};
