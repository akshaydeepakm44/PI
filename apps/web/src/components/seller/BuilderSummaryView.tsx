import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, AlertTriangle, Eye, Printer, Edit3 } from 'lucide-react';
import { BUILDER_FIELD_REGISTRY, SUMMARY_SECTIONS } from '../../config/builderFieldRegistry';
import type { BuilderCompletenessResult } from '../../utils/builderCompleteness';
import { AuthorizedImage } from '../common/AuthorizedImage';

interface BuilderSummaryViewProps {
  propertyData: any;
  completeness: BuilderCompletenessResult;
  onEditSection?: (sectionId: string) => void;
  onPublish?: () => Promise<void> | void;
  isPublishing?: boolean;
}

function formatVal(val: any): string {
  if (val === null || val === undefined || val === '') return 'Not provided';
  if (Array.isArray(val)) return val.length === 0 ? 'Not provided' : `${val.length} item(s)`;
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  return String(val);
}

export const BuilderSummaryView: React.FC<BuilderSummaryViewProps> = ({
  propertyData,
  completeness,
  onEditSection,
  onPublish,
  isPublishing = false,
}) => {
  const [confirmOpen, setConfirmOpen] = useState(false);

  const md = propertyData?.modules_data || {};
  const phases: any[] = Array.isArray(md.phases) ? md.phases : [];
  const blocks: any[] = Array.isArray(md.towers) ? md.towers : [];
  const units: any[] = Array.isArray(md.unit_configurations) ? md.unit_configurations : [];
  const photos: any[] = Array.isArray(propertyData?.photos) ? propertyData.photos : [];
  const points: any[] = Array.isArray(md.neighborhood_points) ? md.neighborhood_points : [];
  const docs: any[] = Array.isArray(propertyData?.documents) ? propertyData.documents : [];

  return (
    <div className="space-y-6 max-w-5xl text-xs" data-testid="builder-summary-view">
      {/* Header & Completeness Meter */}
      <div className="p-5 rounded-xl border border-[#dedede] bg-white space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="text-lg font-bold font-heading text-[#111111]">
              Complete Property Review &amp; Summary
            </h2>
            <p className="text-xs text-[#666]">
              All 16 sections rendered from the live field registry. Review before publishing.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {propertyData?.id && (
              <Link
                to={`/properties/${propertyData.id}?preview=draft`}
                target="_blank"
                className="px-3 py-1.5 rounded-lg border border-[#ddd] bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 flex items-center gap-1.5"
              >
                <Eye size={13} />
                <span>Preview as a buyer</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3 py-1.5 rounded-lg border border-[#ddd] bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
            >
              <Printer size={13} />
              <span>Print / Save PDF</span>
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>Completeness</span>
            <span>{completeness.completedCount}/{completeness.totalRequired} required ({completeness.percent}%)</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
            <div className="h-2 bg-emerald-600 transition-all" style={{ width: `${completeness.percent}%` }} />
          </div>
        </div>

        {!completeness.complete && (
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
            <div className="font-semibold text-amber-900 flex items-center gap-1.5">
              <AlertTriangle size={14} />
              <span>Missing before you can publish:</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {completeness.missing.map((m, idx) => (
                <button
                  key={`${m.section}-${m.field}-${idx}`}
                  type="button"
                  onClick={() => onEditSection?.(m.section)}
                  className="px-2 py-1 rounded bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  {m.sectionLabel}: {m.label} →
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 16 Registry Sections */}
      {SUMMARY_SECTIONS.map((sec) => {
        const fields = BUILDER_FIELD_REGISTRY.filter((f) => f.section === sec.id);
        const secMissing = completeness.missing.filter((m) => m.section === sec.id);
        const badge = sec.required
          ? secMissing.length === 0
            ? { text: 'Complete', cls: 'bg-emerald-100 text-emerald-800' }
            : { text: `Incomplete (${secMissing.length} missing)`, cls: 'bg-amber-100 text-amber-800' }
          : { text: 'Optional', cls: 'bg-slate-100 text-slate-700' };

        return (
          <div key={sec.id} className="p-4 rounded-xl border border-[#dedede] bg-white space-y-3" data-testid={`summary-section-${sec.id}`}>
            <div className="flex items-center justify-between border-b border-[#eee] pb-2">
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm text-[#10261a]">{sec.label}</h3>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${badge.cls}`}>
                  {badge.text}
                </span>
                {sec.id === 'status_ownership' && (
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                    Ownership: Private, never shown to buyers
                  </span>
                )}
              </div>
              {onEditSection && (
                <button
                  type="button"
                  onClick={() => onEditSection(sec.editTarget)}
                  className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Edit3 size={12} />
                  <span>Edit</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {fields.map((f) => {
                const raw = f.getValue(propertyData);
                return (
                  <div key={f.id} className="p-2 rounded bg-[#fafafa] border border-[#f0f0f0]">
                    <div className="text-[11px] font-semibold text-slate-600">{f.label}</div>
                    <div className="text-xs text-slate-900 mt-0.5">{formatVal(raw)}</div>
                  </div>
                );
              })}
            </div>

            {/* Rich detail tables/grids for key sections */}
            {sec.id === 'phases' && phases.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-50 border-b">
                      <th className="p-2">Phase</th>
                      <th className="p-2">RERA No</th>
                      <th className="p-2">Status</th>
                      <th className="p-2">Possession</th>
                    </tr>
                  </thead>
                  <tbody>
                    {phases.map((p, i) => (
                      <tr key={i} className="border-b">
                        <td className="p-2 font-semibold">{p.name || 'Not provided'}</td>
                        <td className="p-2">{p.reraNo || 'Not provided'}</td>
                        <td className="p-2">{p.phaseStatus || 'Not provided'}</td>
                        <td className="p-2">{p.possessionDate || 'Not provided'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {sec.id === 'blocks' && blocks.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-50 border-b">
                      <th className="p-2">Block</th>
                      <th className="p-2">Phase</th>
                      <th className="p-2">Floors</th>
                      <th className="p-2">Units / Floor</th>
                      <th className="p-2">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {blocks.map((b, i) => (
                      <tr key={i} className="border-b">
                        <td className="p-2 font-semibold">{b.name || 'Not provided'}</td>
                        <td className="p-2">{b.phase || 'Not provided'}</td>
                        <td className="p-2">{b.floors ?? 'Not provided'}</td>
                        <td className="p-2">{b.unitsPerFloor ?? 'Not provided'}</td>
                        <td className="p-2">{(Number(b.floors) || 0) * (Number(b.unitsPerFloor) || 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {sec.id === 'unit_configuration' && units.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {units.map((u, i) => (
                  <div key={i} className="p-3 rounded-lg border border-[#e5e5e5] bg-[#fcfcfc] space-y-1 text-[11px]">
                    <div className="font-bold text-slate-900">{u.label || `Unit #${i + 1}`} — {u.bhk}</div>
                    <div>Area: {u.area} sq ft ({u.area_type}) · Carpet: {u.carpet_area || 'Not provided'} · Facing: {u.facing || 'Not provided'}</div>
                    <div>Price: ₹{Number(u.price || 0).toLocaleString('en-IN')} · Base Rate: {u.base_rate || 'Not provided'}</div>
                    {u.floor_plan_image && (
                      <AuthorizedImage src={u.floor_plan_image} alt={`${u.label} floor plan`} className="w-24 h-16 object-cover rounded border mt-1" />
                    )}
                  </div>
                ))}
              </div>
            )}

            {sec.id === 'media' && photos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {photos.map((ph, i) => (
                  <div key={i} className="w-28 space-y-1">
                    <AuthorizedImage src={ph.thumb_url || ph.url} alt={ph.alt || ph.caption || 'Photo'} className="w-28 h-20 object-cover rounded border" />
                    <div className="text-[10px] text-slate-600 truncate">{ph.caption || ph.filename || 'Photo'}</div>
                  </div>
                ))}
              </div>
            )}

            {sec.id === 'neighborhood' && points.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-50 border-b">
                      <th className="p-2">Place</th>
                      <th className="p-2">Category</th>
                      <th className="p-2">Source</th>
                      <th className="p-2">Route</th>
                    </tr>
                  </thead>
                  <tbody>
                    {points.map((pt, i) => (
                      <tr key={i} className="border-b">
                        <td className="p-2 font-semibold">{pt.name}</td>
                        <td className="p-2">{pt.category}</td>
                        <td className="p-2">{pt.source}</td>
                        <td className="p-2">
                          {pt.route_unavailable || pt.road_distance_km == null
                            ? 'Route unavailable'
                            : `${pt.road_distance_km} km (${pt.driving_minutes}m drive / ${pt.walking_minutes}m walk)`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {sec.id === 'documents' && docs.length > 0 && (
              <ul className="list-disc pl-5 text-[11px] space-y-1">
                {docs.map((doc, i) => (
                  <li key={i}>{doc.filename || doc.name || doc.url}</li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      {/* Bottom Publish Bar */}
      {onPublish && (() => {
        const isPublished = propertyData?.status === 'published';
        const hasChanges = Boolean(propertyData?.has_unpublished_changes);
        const alreadyLiveNoChanges = isPublished && !hasChanges;
        return (
          <div className="p-4 rounded-xl border border-[#bfddc9] bg-[#eef7f1] flex items-center justify-between flex-wrap gap-3">
            <div>
              <strong className="text-sm text-[#1e6b3a] block">
                {alreadyLiveNoChanges
                  ? 'Published Live'
                  : isPublished && hasChanges
                  ? 'Live with Unpublished Edits'
                  : completeness.complete
                  ? 'Ready to Publish Live'
                  : 'Complete required items to publish'}
              </strong>
              <span className="text-[11px] text-slate-600">
                {alreadyLiveNoChanges
                  ? 'This listing is currently live and visible to customers.'
                  : !completeness.complete
                  ? `${completeness.missing.length} required item(s) still missing.`
                  : 'All required sections are complete.'}
              </span>
            </div>
            <button
              type="button"
              disabled={!completeness.complete || isPublishing || alreadyLiveNoChanges}
              onClick={() => setConfirmOpen(true)}
              className="px-4 py-2 rounded-lg bg-[#10261a] hover:bg-[#1e6b3a] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <CheckCircle2 size={14} />
              <span>
                {isPublishing
                  ? 'Publishing…'
                  : alreadyLiveNoChanges
                  ? 'Published ✓'
                  : isPublished && hasChanges
                  ? 'Update Live Listing'
                  : 'Publish Listing'}
              </span>
            </button>
          </div>
        );
      })()}

      {confirmOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-5 max-w-sm w-full space-y-3 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">Confirm Publication</h3>
            <p className="text-xs text-slate-600">
              Publish this property live? It will become visible in the customer directory immediately.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-3 py-1.5 rounded border border-[#ddd] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  setConfirmOpen(false);
                  await onPublish?.();
                }}
                className="px-3.5 py-1.5 rounded bg-[#10261a] text-white text-xs font-semibold cursor-pointer"
              >
                Confirm &amp; Publish
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
