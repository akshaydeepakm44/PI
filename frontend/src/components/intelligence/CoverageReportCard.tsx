import React, { useState } from 'react';

export type CoverageStatus =
  | 'found'
  | 'conflict'
  | 'from_link'
  | 'not_found'
  | 'not_searched_yet'
  | 'waiting_review'
  | 'blocked_policy';

export interface CoverageFieldItem {
  key: string;
  label: string;
  priority_tier?: 'core' | 'important' | 'extended';
  required?: boolean;
  unit?: string | null;
  status: CoverageStatus;
  status_label?: string;
  from_link?: boolean;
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

export interface CoverageTierSummary {
  filled: number;
  total: number;
  label: string;
}

export interface CoverageReportData {
  filled_count: number;
  total_count: number;
  from_link_count?: number;
  summary_label: string;
  tiers?: {
    core: CoverageTierSummary;
    important: CoverageTierSummary;
    extended: CoverageTierSummary;
  };
  blocked_domains?: string[];
  waiting_review_domains?: string[];
  budget_exhausted?: boolean;
  groups: CoverageGroup[];
}

interface Props {
  coverage: CoverageReportData;
  onFillField?: (key: string, value: string) => void;
  onSearchMoreDetails?: () => void;
}

const STATUS_BADGE: Record<CoverageStatus, { defaultLabel: string; cls: string }> = {
  found: { defaultLabel: 'Found', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  conflict: { defaultLabel: 'Conflict', cls: 'bg-amber-50 text-amber-800 border-amber-300' },
  from_link: { defaultLabel: 'from the link (not read from the page)', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  not_found: { defaultLabel: 'Not found in the sources checked', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  not_searched_yet: { defaultLabel: 'Not searched yet', cls: 'bg-slate-50 text-slate-600 border-slate-200' },
  waiting_review: { defaultLabel: 'Waiting for site review', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  blocked_policy: { defaultLabel: 'Blocked by site policy', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
};

export const CoverageReportCard: React.FC<Props> = ({
  coverage,
  onFillField,
  onSearchMoreDetails,
}) => {
  const [showExtended, setShowExtended] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const allFields = coverage.groups.flatMap((g) => g.fields);
  const coreFields = allFields.filter((f) => (f.priority_tier || 'extended') === 'core');
  const importantFields = allFields.filter((f) => f.priority_tier === 'important');
  const extendedFields = allFields.filter((f) => !f.priority_tier || f.priority_tier === 'extended');

  const coreSummary = coverage.tiers?.core || {
    filled: coreFields.filter((f) => f.status === 'found' || f.status === 'conflict').length,
    total: coreFields.length || 12,
    label: `Core: ${coreFields.filter((f) => f.status === 'found' || f.status === 'conflict').length} of ${coreFields.length || 12}`,
  };
  const impSummary = coverage.tiers?.important || {
    filled: importantFields.filter((f) => f.status === 'found' || f.status === 'conflict').length,
    total: importantFields.length || 8,
    label: `Important: ${importantFields.filter((f) => f.status === 'found' || f.status === 'conflict').length} of ${importantFields.length || 8}`,
  };
  const extSummary = coverage.tiers?.extended || {
    filled: extendedFields.filter((f) => f.status === 'found' || f.status === 'conflict').length,
    total: extendedFields.length,
    label: `More details (${extendedFields.filter((f) => f.status === 'found' || f.status === 'conflict').length} of ${extendedFields.length})`,
  };

  const pct = (filled: number, total: number) =>
    total > 0 ? Math.min(100, Math.round((filled / total) * 100)) : 0;

  const renderFieldRow = (fld: CoverageFieldItem) => {
    const badge = STATUS_BADGE[fld.status] || STATUS_BADGE.not_found;
    const labelText = fld.status_label || badge.defaultLabel;
    const isMissing =
      fld.status === 'not_found' ||
      fld.status === 'not_searched_yet' ||
      fld.status === 'waiting_review' ||
      fld.status === 'blocked_policy';

    return (
      <div key={fld.key} className="px-3.5 py-2.5 text-xs space-y-1">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="font-semibold text-slate-800">
            {fld.label}
            {fld.unit ? <span className="text-slate-500 font-normal"> ({fld.unit})</span> : null}
          </span>
          <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${badge.cls}`}>
            {labelText}
          </span>
        </div>

        {fld.value !== undefined && fld.value !== null && fld.value !== '' && (
          <div className="text-slate-900 font-medium">
            {Array.isArray(fld.value) ? fld.value.join(', ') : String(fld.value)}
            {fld.source_domain && (
              <span className="ml-2 text-[11px] text-slate-500">— {fld.source_domain}</span>
            )}
          </div>
        )}

        {fld.quote && (
          <div className="text-[11px] text-slate-500 italic">&ldquo;{fld.quote}&rdquo;</div>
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
  };

  return (
    <div className="p-5 bg-white rounded-xl border border-slate-200 space-y-4" data-testid="coverage-report">
      {/* Tiered Header */}
      <div className="space-y-3" data-testid="coverage-header">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">Property Data Coverage</h3>
            <p className="text-xs text-slate-600">
              Core facts are checked first, followed by Important project specs.
            </p>
          </div>
          {Boolean(coverage.from_link_count && coverage.from_link_count > 0) && (
            <span className="px-2.5 py-1 rounded-full bg-sky-50 border border-sky-200 text-[11px] font-semibold text-sky-900">
              {coverage.from_link_count} from the link (not read from the page)
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold text-slate-900">
              <span>{coreSummary.label}</span>
              <span>{pct(coreSummary.filled, coreSummary.total)}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden" role="progressbar" aria-valuenow={coreSummary.filled} aria-valuemax={coreSummary.total}>
              <div className="h-full bg-teal-700 transition-all" style={{ width: `${pct(coreSummary.filled, coreSummary.total)}%` }} />
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold text-slate-900">
              <span>{impSummary.label}</span>
              <span>{pct(impSummary.filled, impSummary.total)}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden" role="progressbar" aria-valuenow={impSummary.filled} aria-valuemax={impSummary.total}>
              <div className="h-full bg-slate-700 transition-all" style={{ width: `${pct(impSummary.filled, impSummary.total)}%` }} />
            </div>
          </div>
        </div>
      </div>

      {/* Core Fields */}
      <div className="rounded-lg border border-slate-200 overflow-hidden">
        <div className="px-3.5 py-2 bg-slate-100 text-xs font-bold text-slate-900">
          {coreSummary.label}
        </div>
        <div className="divide-y divide-slate-100">{coreFields.map(renderFieldRow)}</div>
      </div>

      {/* Important Fields */}
      {importantFields.length > 0 && (
        <div className="rounded-lg border border-slate-200 overflow-hidden">
          <div className="px-3.5 py-2 bg-slate-50 text-xs font-bold text-slate-900">
            {impSummary.label}
          </div>
          <div className="divide-y divide-slate-100">{importantFields.map(renderFieldRow)}</div>
        </div>
      )}

      {/* Extended Fields (collapsed by default) */}
      {extendedFields.length > 0 && (
        <div className="rounded-lg border border-slate-200 overflow-hidden">
          <div className="px-3.5 py-2.5 bg-slate-50 flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowExtended((v) => !v)}
              className="text-xs font-bold text-slate-900 cursor-pointer flex items-center gap-1.5"
            >
              <span>{extSummary.label}</span>
              <span>{showExtended ? '▲' : '▼'}</span>
            </button>
            {onSearchMoreDetails && (
              <button
                type="button"
                onClick={onSearchMoreDetails}
                className="px-2.5 py-1 rounded border border-slate-300 bg-white text-[11px] font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                Search more details
              </button>
            )}
          </div>
          {showExtended && (
            <div className="divide-y divide-slate-100">{extendedFields.map(renderFieldRow)}</div>
          )}
        </div>
      )}
    </div>
  );
};
