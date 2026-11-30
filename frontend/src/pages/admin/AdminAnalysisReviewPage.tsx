import React, { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { adminFeedbackApi } from '../../services/api';

interface QueueCard {
  id: string;
  target_type: string;
  property_id: number | null;
  demo_sample: string | null;
  is_demo: boolean;
  property_or_sample_name: string;
  section: string;
  generated_at: string | null;
  generated_by: string;
  prompt_version: string;
  findings_count: number;
  reviewed_count: number;
  average_rating: number | null;
  changed_since_reviewed: boolean;
  link_path: string;
}

export const AdminAnalysisReviewPage: React.FC = () => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'queue' | 'client_needs'>('queue');
  const [summary, setSummary] = useState<any>(null);
  const [queueItems, setQueueItems] = useState<QueueCard[]>([]);
  const [feedbackItems, setFeedbackItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Queue filters
  const [filterType, setFilterType] = useState('');
  const [filterSection, setFilterSection] = useState('');
  const [filterRating, setFilterRating] = useState('');
  const [filterGeneratedBy, setFilterGeneratedBy] = useState('');
  const [filterTag, setFilterTag] = useState('');
  const [filterUnreviewed, setFilterUnreviewed] = useState(false);

  // Client needs search
  const [searchText, setSearchText] = useState('');

  const isAdmin = true;

  const loadData = async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const [sumRes, qRes, fbRes] = await Promise.all([
        adminFeedbackApi.summary(),
        adminFeedbackApi.queue({
          target_type: filterType || undefined,
          section: filterSection || undefined,
          rating: filterRating || undefined,
          generated_by: filterGeneratedBy || undefined,
          tag: filterTag || undefined,
          unreviewed: filterUnreviewed || undefined,
        }),
        adminFeedbackApi.list({ q: searchText || undefined, page_size: 200 }),
      ]);
      setSummary(sumRes);
      setQueueItems(qRes.items || []);
      setFeedbackItems(fbRes.items || []);
    } catch {
      setError('Could not load analysis review data. Check that the backend is running and you are signed in as admin.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [isAdmin, filterType, filterSection, filterRating, filterGeneratedBy, filterTag, filterUnreviewed]);

  const handleStatusChange = async (fbId: number, status: 'new' | 'reviewed' | 'actioned') => {
    try {
      await adminFeedbackApi.update(fbId, { status });
      setFeedbackItems((prev) => prev.map((it) => (it.id === fbId ? { ...it, status } : it)));
    } catch {
      setError('Could not update status.');
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    const token = localStorage.getItem('hi_in_token');
    const url = adminFeedbackApi.exportUrl(format);
    const resp = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!resp.ok) {
      setError('Export failed.');
      return;
    }
    const blob = await resp.blob();
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = `analysis_feedback_export.${format}`;
    a.click();
    URL.revokeObjectURL(dlUrl);
  };

  const groupedNeeds = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const filtered = feedbackItems.filter((it) => {
      if (!it.description && !it.preferred_version) return false;
      if (!q) return true;
      return (
        (it.description || '').toLowerCase().includes(q) ||
        (it.preferred_version || '').toLowerCase().includes(q) ||
        (it.section || '').toLowerCase().includes(q)
      );
    });
    const groups: Record<string, any[]> = {};
    for (const item of filtered) {
      const sec = item.section || item.module || 'general';
      if (!groups[sec]) groups[sec] = [];
      groups[sec].push(item);
    }
    return groups;
  }, [feedbackItems, searchText]);

  if (!isAdmin) {
    return (
      <div className="max-w-2xl mx-auto p-6 bg-white rounded-xl border border-slate-200 text-sm text-slate-700">
        <h1 className="text-lg font-bold text-slate-900">Admin access required</h1>
        <p className="mt-1">Only administrators can view or submit analysis reviews.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">AI Analysis Review</h1>
          <p className="text-sm text-slate-600">
            Internal quality review across live analyses and labelled demo reports. Feedback is stored for manual prompt/engine review only.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('json')}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
          >
            Export JSON
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900" role="alert">
          {error}
        </div>
      )}

      {/* Summary Strip */}
      {summary && (
        <section aria-label="Review summary" className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="p-3.5 rounded-xl bg-white border border-slate-200">
            <div className="text-xs text-slate-500 font-medium">Good</div>
            <div className="text-2xl font-bold text-emerald-800">{summary.overall?.good ?? 0}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-white border border-slate-200">
            <div className="text-xs text-slate-500 font-medium">Average</div>
            <div className="text-2xl font-bold text-amber-800">{summary.overall?.average ?? 0}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-white border border-slate-200">
            <div className="text-xs text-slate-500 font-medium">Bad</div>
            <div className="text-2xl font-bold text-rose-800">{summary.overall?.bad ?? 0}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-white border border-slate-200">
            <div className="text-xs text-slate-500 font-medium">Reviewed coverage</div>
            <div className="text-2xl font-bold text-slate-900">{summary.percent_reviewed ?? 0}%</div>
          </div>
          <div className="p-3.5 rounded-xl bg-white border border-slate-200">
            <div className="text-xs text-slate-500 font-medium">Total reviews</div>
            <div className="text-2xl font-bold text-slate-900">{summary.total_feedback ?? 0}</div>
          </div>
        </section>
      )}

      {/* Tabs */}
      <div className="flex border-b border-slate-200 gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('queue')}
          className={`px-4 py-2 text-sm font-semibold border-b-2 cursor-pointer ${
            activeTab === 'queue' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500'
          }`}
        >
          Review Queue ({queueItems.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('client_needs')}
          className={`px-4 py-2 text-sm font-semibold border-b-2 cursor-pointer ${
            activeTab === 'client_needs' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500'
          }`}
        >
          Client Needs ({feedbackItems.filter((f) => f.description || f.preferred_version).length})
        </button>
      </div>

      {activeTab === 'queue' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 p-3 bg-white rounded-xl border border-slate-200 text-xs">
            <select aria-label="Filter by type" value={filterType} onChange={(e) => setFilterType(e.target.value)} className="p-2 rounded border border-slate-300 bg-white">
              <option value="">All types</option>
              <option value="section_analysis">Section analysis</option>
              <option value="advisor_read">Advisor read</option>
              <option value="standout">Standout</option>
              <option value="comparison">Comparison</option>
              <option value="property_analysis_demo">Demo report</option>
            </select>
            <input aria-label="Filter by section" value={filterSection} onChange={(e) => setFilterSection(e.target.value)} placeholder="Section (e.g. pricing)" className="p-2 rounded border border-slate-300" />
            <select aria-label="Filter by rating" value={filterRating} onChange={(e) => setFilterRating(e.target.value)} className="p-2 rounded border border-slate-300 bg-white">
              <option value="">All ratings</option>
              <option value="good">Good</option>
              <option value="average">Average</option>
              <option value="bad">Bad</option>
            </select>
            <select aria-label="Filter by source" value={filterGeneratedBy} onChange={(e) => setFilterGeneratedBy(e.target.value)} className="p-2 rounded border border-slate-300 bg-white">
              <option value="">All sources</option>
              <option value="llm">LLM</option>
              <option value="calculation">Calculation</option>
              <option value="demo">Demo</option>
            </select>
            <input aria-label="Filter by tag" value={filterTag} onChange={(e) => setFilterTag(e.target.value)} placeholder="Tag" className="p-2 rounded border border-slate-300" />
            <label className="flex items-center gap-2 px-2 cursor-pointer">
              <input type="checkbox" checked={filterUnreviewed} onChange={(e) => setFilterUnreviewed(e.target.checked)} />
              <span>Unreviewed only</span>
            </label>
          </div>

          {loading ? (
            <p className="text-sm text-slate-600">Loading review queue…</p>
          ) : queueItems.length === 0 ? (
            <div className="p-6 bg-white rounded-xl border border-slate-200 text-sm text-slate-600">
              No analysis cards match the current filters.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {queueItems.map((card) => (
                <Link
                  key={card.id}
                  to={card.link_path}
                  className="block p-4 bg-white rounded-xl border border-slate-200 hover:border-teal-600 shadow-xs transition-colors space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-teal-800">{card.target_type}</span>
                    <div className="flex items-center gap-1.5">
                      {card.is_demo && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900">
                          Demo
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-800">
                        {card.generated_by}
                      </span>
                    </div>
                  </div>
                  <h2 className="text-base font-bold text-slate-900">{card.property_or_sample_name}</h2>
                  <div className="text-xs text-slate-600">
                    Section: <strong>{card.section}</strong> · Prompt: <code>{card.prompt_version}</code>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-700 pt-2 border-t border-slate-100">
                    <span>{card.findings_count} findings · {card.reviewed_count} reviews</span>
                    <span>Avg: {card.average_rating ?? '—'}</span>
                  </div>
                  {card.changed_since_reviewed && (
                    <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-semibold">
                      Changed since reviewed
                    </span>
                  )}
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'client_needs' && (
        <div className="space-y-4">
          <input
            type="search"
            aria-label="Search client needs descriptions"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search descriptions or preferred wording..."
            className="w-full max-w-md p-2.5 rounded-lg border border-slate-300 bg-white text-sm"
          />

          {Object.keys(groupedNeeds).length === 0 ? (
            <div className="p-6 bg-white rounded-xl border border-slate-200 text-sm text-slate-600">
              No written reviewer descriptions found yet.
            </div>
          ) : (
            Object.entries(groupedNeeds).map(([sec, items]) => (
              <div key={sec} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700">{sec} ({items.length})</h2>
                {items.map((item) => (
                  <div key={item.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {item.target_key} · <span className="uppercase">{item.rating}</span>
                      </span>
                      <div className="flex items-center gap-1">
                        {(['new', 'reviewed', 'actioned'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => handleStatusChange(item.id, st)}
                            className={`px-2.5 py-0.5 rounded-full font-semibold cursor-pointer ${
                              item.status === st ? 'bg-slate-900 text-white' : 'bg-white border border-slate-300 text-slate-700'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>
                    {item.description && <p className="text-slate-800">{item.description}</p>}
                    {item.preferred_version && (
                      <p className="text-slate-700 italic">Preferred wording: {item.preferred_version}</p>
                    )}
                  </div>
                ))}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
