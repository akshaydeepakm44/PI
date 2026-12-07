import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { adminApi } from '../../services/api';
import { Database, CheckCircle, Activity, Wifi, RotateCw, AlertTriangle, ShieldCheck, ExternalLink, Info } from 'lucide-react';
import { Badge } from '../../components/common/Badge';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';

export const DataSourcesPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [isPinging, setIsPinging] = useState(false);

  const { data: sources, isLoading } = useQuery({
    queryKey: ['admin-sources'],
    queryFn: () => adminApi.getDataSources(),
    retry: false,
  });

  const { data: domainPolicies, error: policiesErr } = useQuery({
    queryKey: ['admin-domain-policies'],
    queryFn: () => adminApi.getDomainPolicies(),
    retry: false,
  });

  const { data: reviewQueue } = useQuery({
    queryKey: ['admin-domain-review-queue'],
    queryFn: () => adminApi.getDomainReviewQueue(),
    retry: false,
  });

  const { data: reviewShortcut } = useQuery({
    queryKey: ['admin-domain-review-shortcut'],
    queryFn: () => adminApi.getDomainReviewShortcut(),
    retry: false,
  });

  const [editingDomain, setEditingDomain] = useState<string | null>(null);
  const [editPolicy, setEditPolicy] = useState<'allow' | 'user_content_only' | 'blocked'>('user_content_only');
  const [reviewerName, setReviewerName] = useState('');
  const [termsUrl, setTermsUrl] = useState('');
  const [policyNote, setPolicyNote] = useState('');
  const [policyError, setPolicyError] = useState<string | null>(null);

  const policyMutation = useMutation({
    mutationFn: ({ domain, payload }: { domain: string; payload: any }) =>
      adminApi.updateDomainPolicy(domain, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-domain-policies'] });
      queryClient.invalidateQueries({ queryKey: ['admin-domain-review-shortcut'] });
      setEditingDomain(null);
      setReviewerName('');
      setTermsUrl('');
      setPolicyNote('');
      setPolicyError(null);
    },
    onError: (err: any) => {
      setPolicyError(err?.response?.data?.detail || 'Admin permission, reviewer name, and terms URL are required.');
    }
  });

  const pingMutation = useMutation({
    mutationFn: () => adminApi.pingLiveSources(),
    onMutate: () => setIsPinging(true),
    onSuccess: (updatedSources) => {
      queryClient.setQueryData(['admin-sources'], updatedSources);
    },
    onSettled: () => setIsPinging(false)
  });

  if (isLoading) {
    return <LoadingSpinner message="Checking external data providers status..." />;
  }

  // Provider documentation & access policies mapping
  const providerPolicies: Record<string, {
    attribution: string;
    rateLimit: string;
    auth: string;
    caching: string;
    docUrl: string;
  }> = {
    'OpenStreetMap Nominatim': {
      attribution: 'OpenStreetMap contributors under ODbL license',
      rateLimit: 'Max 1 request / second (strictly enforced via backend RateLimiter)',
      auth: 'Custom User-Agent header (HI-IN-PropertyDirectory/2.0); no client secret exposed',
      caching: 'Results cached for 7 days in memory and database',
      docUrl: 'https://operations.osmfoundation.org/policies/nominatim/'
    },
    'OpenStreetMap Overpass API': {
      attribution: 'OpenStreetMap contributors under ODbL license',
      rateLimit: '2 concurrent slots, 10s query timeout with automatic public mirror fallbacks',
      auth: 'Anonymous HTTP POST with bounded QL queries',
      caching: 'POIs cached per property coordinate radius',
      docUrl: 'https://wiki.openstreetmap.org/wiki/Overpass_API'
    },
    'OSRM Road Routing Engine': {
      attribution: 'Project OSRM / OpenStreetMap routing graph',
      rateLimit: 'Demonstration public endpoint; bounded requests with road graph caching',
      auth: 'No secret required; strictly vehicular road graph without live traffic',
      caching: 'Route distances and turn geometry cached for 3 days',
      docUrl: 'http://project-osrm.org/'
    },
    'Open-Meteo Air Quality (CAMS)': {
      attribution: 'Copernicus Atmosphere Monitoring Service (CAMS) & Open-Meteo',
      rateLimit: 'Free non-commercial tier: up to 10,000 daily API calls',
      auth: 'No API key required for non-commercial research tier',
      caching: 'Hourly air quality observations cached for 3 hours',
      docUrl: 'https://open-meteo.com/en/docs/air-quality-api'
    }
  };

  return (
    <div className="space-y-6">
      {/* Header with Live Ping Action */}
      <div className="bg-white p-6 rounded-lg border border-brand-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">External Geospatial & Environmental Providers</h1>
          <p className="text-xs text-slate-500 mt-1">
            Live operational status, measured round-trip latencies, access policies, and compliance attributions.
          </p>
        </div>

        <button
          onClick={() => pingMutation.mutate()}
          disabled={isPinging}
          className="px-4 py-2 bg-brand-primary text-white font-semibold rounded text-xs flex items-center gap-2 hover:bg-brand-primaryHover disabled:opacity-50 self-start sm:self-auto"
        >
          <RotateCw size={13} className={isPinging ? 'animate-spin' : ''} />
          <span>{isPinging ? 'Pinging All Providers...' : 'Ping All Live Providers'}</span>
        </button>
      </div>

      {/* Security & Access Policy Notice */}
      <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-start gap-2.5">
        <ShieldCheck size={16} className="text-emerald-700 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <span className="font-semibold block">Zero-Secret Exposure Architecture</span>
          <p className="text-[11px] text-emerald-800 leading-relaxed">
            All external API interactions are orchestrated exclusively through backend micro-services (`apps/api/app/services/`). API keys, custom user-agents, and private headers are protected by server-side environment variables and are never forwarded to the browser or stored in client-side bundles.
          </p>
        </div>
      </div>

      {/* Providers Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sources?.map((src) => {
          const policy = providerPolicies[src.name] || {
            attribution: 'Open-access public provider',
            rateLimit: 'Bounded with rate limiter',
            auth: 'Server-side only',
            caching: 'In-memory TTL cache',
            docUrl: '#'
          };

          return (
            <div key={src.id} className="bg-white p-5 rounded-lg border border-brand-border text-xs space-y-4">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <Database size={16} className="text-slate-700" />
                  <div>
                    <h3 className="font-bold text-sm text-slate-900">{src.name}</h3>
                    <span className="text-[10px] text-slate-400 font-mono uppercase">{src.source_type}</span>
                  </div>
                </div>
                <Badge
                  variant={src.status === 'healthy' ? 'verified' : src.status === 'degraded' ? 'warn' : 'unverified'}
                  className="capitalize"
                >
                  {src.status}
                </Badge>
              </div>

              {/* Observed Latency & Health */}
              <div className="p-3 bg-slate-50 rounded border border-slate-200 grid grid-cols-2 gap-3 text-[11px] font-mono">
                <div>
                  <span className="text-slate-400 block text-[9px] uppercase">Measured Round-Trip</span>
                  <span className={`font-bold flex items-center gap-1 ${
                    src.latency_ms > 2000 ? 'text-amber-600' : 'text-emerald-700'
                  }`}>
                    <Activity size={12} /> {src.latency_ms} ms
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[9px] uppercase">Last Health Verification</span>
                  <span className="text-slate-800 font-semibold">
                    {new Date(src.last_checked).toLocaleTimeString()}
                  </span>
                </div>
              </div>

              {/* Access Policy & Attribution */}
              <div className="space-y-1.5 pt-1 text-[11px] text-slate-600">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-400 text-[10px] font-mono uppercase shrink-0">Rate Policy:</span>
                  <span className="text-right text-slate-700">{policy.rateLimit}</span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-400 text-[10px] font-mono uppercase shrink-0">Attribution:</span>
                  <span className="text-right text-slate-700">{policy.attribution}</span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-400 text-[10px] font-mono uppercase shrink-0">Caching:</span>
                  <span className="text-right text-slate-700">{policy.caching}</span>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400 font-mono">
                <span>Endpoint: {src.source_type}</span>
                <a
                  href={policy.docUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 hover:underline flex items-center gap-1"
                >
                  <span>Policy Docs</span>
                  <ExternalLink size={10} />
                </a>
              </div>
            </div>
          );
        })}
      </div>

      {/* Domains Awaiting Review Queue */}
      <div className="bg-white p-6 rounded-lg border border-brand-border space-y-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Domains awaiting review</h2>
          <p className="text-xs text-slate-500">
            Unreviewed domains with relevant property search hits, sorted by hit count. Human reviewer name and terms URL required before changing status.
          </p>
        </div>
        {(reviewQueue || []).length === 0 ? (
          <p className="text-xs text-slate-500">No domains awaiting review.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Domain</th>
                  <th className="py-2 pr-3">Relevant Hits</th>
                  <th className="py-2 pr-3">Links</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {(reviewQueue || []).map((q: any) => (
                  <tr key={q.domain} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 pr-3 font-mono font-semibold text-slate-800">{q.domain}</td>
                    <td className="py-2 pr-3 text-slate-700">{q.relevant_hits}</td>
                    <td className="py-2 pr-3 space-x-3">
                      <a href={q.terms_url} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">Terms</a>
                      <a href={q.robots_url} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">robots.txt</a>
                    </td>
                    <td className="py-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDomain(q.domain);
                          setEditPolicy('user_content_only');
                          setReviewerName('');
                          setTermsUrl(q.terms_url);
                          setPolicyError(null);
                        }}
                        className="text-blue-600 hover:underline font-semibold cursor-pointer"
                      >
                        Review
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Domain Review Shortcut */}
      {policiesErr && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 font-semibold flex items-center justify-between gap-2">
          <span>Admin sign-in required to view domain policies and review queue.</span>
          <a href="/login?role=admin" className="px-3 py-1.5 rounded-lg bg-amber-900 text-white">
            Sign in as Admin
          </a>
        </div>
      )}
      {reviewShortcut && reviewShortcut.domains && reviewShortcut.domains.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3" data-testid="domain-review-shortcut">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Review these {reviewShortcut.domains.length} domains
            </h2>
            <p className="text-xs text-slate-600">
              Read-only robots.txt check and estimated fields. Reviewer name and Terms URL are required before saving.
            </p>
          </div>
          <div className="divide-y divide-slate-100">
            {reviewShortcut.domains.map((item: any) => (
              <div key={item.domain} className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-slate-900">{item.domain}</span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                      tier: {item.tier}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 text-[10px] font-semibold">
                      {item.pages_found} pages found
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 text-[10px] font-semibold">
                      robots.txt: {item.robots_check}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-900 text-[10px] font-semibold">
                      login/paywall: {item.login_or_paywall}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Could fill: <span className="font-medium">{(item.fields_could_fill || []).join(', ')}</span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px]">
                    <a href={item.terms_url} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
                      Terms URL
                    </a>
                    <a href={item.robots_url} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
                      robots.txt
                    </a>
                    <a href={item.sample_page_url} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
                      Sample page
                    </a>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingDomain(item.domain);
                    setEditPolicy(item.current_policy || 'user_content_only');
                    setReviewerName('');
                    setTermsUrl(item.terms_url || '');
                    setPolicyNote('');
                    setPolicyError(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  Review
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Domain Policies Table */}
      <div className="bg-white p-6 rounded-lg border border-brand-border space-y-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Web Domain Policies</h2>
          <p className="text-xs text-slate-500">
            Default for unknown domains: <strong>{domainPolicies?.default_unknown_policy || 'user_content_only'}</strong>. A human sets <code>allow</code> only after reviewing site terms and robots rules.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3">Domain</th>
                <th className="py-2 pr-3">Policy</th>
                <th className="py-2 pr-3">Terms Checked</th>
                <th className="py-2 pr-3">Reviewed By</th>
                <th className="py-2 pr-3">Notes</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody>
              {(domainPolicies?.domains || []).map((d: any) => (
                <tr key={d.domain} className="border-b border-slate-100 last:border-0">
                  <td className="py-2 pr-3 font-mono font-semibold text-slate-800">{d.domain}</td>
                  <td className="py-2 pr-3">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      d.policy === 'allow' ? 'bg-emerald-100 text-emerald-800' :
                      d.policy === 'blocked' ? 'bg-rose-100 text-rose-800' :
                      'bg-amber-100 text-amber-800'
                    }`}>
                      {d.policy}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-slate-600">{d.terms_checked_date || '—'}</td>
                  <td className="py-2 pr-3 text-slate-600">{d.reviewed_by || '—'}</td>
                  <td className="py-2 pr-3 text-slate-600">{d.notes}</td>
                  <td className="py-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDomain(d.domain);
                        setEditPolicy(d.policy);
                        setReviewerName(d.reviewed_by || '');
                        setTermsUrl(d.terms_url || '');
                        setPolicyError(null);
                      }}
                      className="text-blue-600 hover:underline font-semibold cursor-pointer"
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {editingDomain && (
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
            <div className="font-bold text-slate-900">Update policy for {editingDomain}</div>
            {policyError && <div className="text-rose-700 font-semibold">{policyError}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                value={editPolicy}
                onChange={(e) => setEditPolicy(e.target.value as any)}
                className="p-2 rounded border border-slate-300 bg-white"
              >
                <option value="user_content_only">user_content_only</option>
                <option value="allow">allow</option>
                <option value="blocked">blocked</option>
              </select>
              <input
                type="text"
                value={reviewerName}
                onChange={(e) => setReviewerName(e.target.value)}
                placeholder="Human reviewer name *"
                className="p-2 rounded border border-slate-300 bg-white"
              />
              <input
                type="url"
                value={termsUrl}
                onChange={(e) => setTermsUrl(e.target.value)}
                placeholder="https://example.com/terms *"
                className="p-2 rounded border border-slate-300 bg-white"
              />
            </div>
            <input
              type="text"
              value={policyNote}
              onChange={(e) => setPolicyNote(e.target.value)}
              placeholder="Review note (optional)"
              className="w-full p-2 rounded border border-slate-300 bg-white"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!reviewerName.trim() || !termsUrl.trim()) {
                    setPolicyError('Reviewer name and Terms URL are required before saving.');
                    return;
                  }
                  policyMutation.mutate({
                    domain: editingDomain,
                    payload: {
                      policy: editPolicy,
                      reviewer_name: reviewerName.trim(),
                      terms_url: termsUrl.trim(),
                      notes: policyNote.trim() || undefined,
                    },
                  });
                }}
                disabled={policyMutation.isPending}
                className="px-3 py-1.5 rounded bg-slate-900 text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                Save Policy
              </button>
              <button
                type="button"
                onClick={() => setEditingDomain(null)}
                className="px-3 py-1.5 rounded border border-slate-300 text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
