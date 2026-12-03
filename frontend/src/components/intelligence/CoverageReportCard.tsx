import React, { useState } from 'react';

export type CoverageStatus =
  | 'found'
  | 'conflict'
  | 'not_found'
  | 'not_searched_budget'
  | 'blocked_domain';

export interface CoverageFieldItem {
  key: string;
  label: string;
  required?: boolean;
  unit?: string | null;
  status: CoverageStatus;
  value?: unknown;
  source_domain?: string | null;
  source_url?: string | null;
  quote?: string | null;
  alternatives?: Array<{
    value: unknown;
    source_domain?: string;
    source_url?: string;
    quote?: string;
  }>;
}

export interface CoverageGroup {
  id: string;
  label: string;
  filled_count: number;
  total_count: number;
  fields: CoverageFieldItem[];
}

export interface CoverageReportData {
  filled_count: number;
  total_count: number;
  summary_label: string;
  blocked_domains?: string[];
  budget_exhausted?: boolean;
  groups: CoverageGroup[];
}

interface Props {
  coverage: CoverageReportData;
  onFillField?: (key: string, value: string) => void;
}

const STATUS_BADGE: Record<CoverageStatus, { label: string; cls: string }> = {
  found: { label: 'Found', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  conflict: { label: 'Conflict', cls: 'bg-amber-50 text-amber-800 border-amber-300' },
  not_found: { label: 'Not found', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  not_searched_budget: { label: 'Not searched (budget)', cls: 'bg-orange-50 text-orange-800 border-orange-200' },
  blocked_domain: { label: 'Blocked domain', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
};

export const CoverageReportCard: React.FC<Props> = ({ coverage, onFillField }) => {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    coverage.groups.slice(0, 3).forEach((g) => {
      init[g.id] = true;
    });
    return init;
  });
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="p-5 bg-white rounded-xl border border-slate-200 space-y-4" data-testid="coverage-report">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3 className="text-base font-bold text-slate-900">Field Coverage Report</h3>
          <p className="text-xs text-slate-600">
            16-group property catalogue status. Missing fields can be filled manually below.
          </p>
        </div>
        <span className="px-3 py-1 rounded-full bg-slate-900 text-white text-xs font-semibold">
          {coverage.summary_label}
        </span>
      </div>

      <div className="space-y-2">
        {coverage.groups.map((grp) => {
          const isOpen = Boolean(openGroups[grp.id]);
          return (
            <div key={grp.id} className="rounded-lg border border-slate-200 overflow-hidden">
              <button
                type="button"
                onClick={() => toggleGroup(grp.id)}
                className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-left cursor-pointer"
              >
                <span className="text-xs font-bold text-slate-900">{grp.label}</span>
                <span className="text-[11px] font-semibold text-slate-600">
                  {grp.filled_count} / {grp.total_count} filled {isOpen ? '▲' : '▼'}
                </span>
              </button>

              {isOpen && (
                <div className="divide-y divide-slate-100">
                  {grp.fields.map((fld) => {
                    const badge = STATUS_BADGE[fld.status] || STATUS_BADGE.not_found;
                    const isMissing =
                      fld.status === 'not_found' ||
                      fld.status === 'not_searched_budget' ||
                      fld.status === 'blocked_domain';
                    return (
                      <div key={fld.key} className="px-3.5 py-2.5 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-semibold text-slate-800">
                            {fld.label}
                            {fld.unit ? <span className="text-slate-500 font-normal"> ({fld.unit})</span> : null}
                          </span>
                          <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>

                        {fld.value !== undefined && fld.value !== null && fld.value !== '' && (
                          <div className="text-slate-900 font-medium">
                            {Array.isArray(fld.value) ? fld.value.join(', ') : String(fld.value)}
                            {fld.source_domain && (
                              <span className="ml-2 text-[11px] text-slate-500">
                                — {fld.source_domain}
                              </span>
                            )}
                          </div>
                        )}

                        {fld.quote && (
                          <div className="text-[11px] text-slate-500 italic">
                            &ldquo;{fld.quote}&rdquo;
                          </div>
                        )}

                        {fld.status === 'conflict' && fld.alternatives && fld.alternatives.length > 0 && (
                          <div className="p-2 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900 space-y-0.5">
                            <div className="font-semibold">Conflicting values found:</div>
                            {fld.alternatives.map((alt, i) => (
                              <div key={i}>
                                • {String(alt.value)} ({alt.source_domain || 'source'})
                              </div>
                            ))}
                          </div>
                        )}

                        {isMissing && onFillField && (
                          <div className="flex items-center gap-2 pt-1">
                            <input
                              type="text"
                              value={drafts[fld.key] || ''}
                              onChange={(e) => setDrafts((prev) => ({ ...prev, [fld.key]: e.target.value }))}
                              placeholder={`Enter ${fld.label.toLowerCase()}…`}
                              aria-label={`Fill ${fld.label}`}
                              className="flex-1 px-2.5 py-1 rounded border border-slate-300 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const val = (drafts[fld.key] || '').trim();
                                if (!val) return;
                                onFillField(fld.key, val);
                                setDrafts((prev) => ({ ...prev, [fld.key]: '' }));
                              }}
                              className="px-2.5 py-1 rounded bg-slate-900 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Save
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
