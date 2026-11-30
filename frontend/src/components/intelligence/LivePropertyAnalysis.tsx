import React, { useEffect, useState } from 'react';
import { propertyAnalysisApi } from '../../services/api';
import { AdminFeedback } from '../admin/AdminFeedback';

const FIELD_LABELS: Array<[string, string]> = [
  ['project_name', 'Project Name'],
  ['builder', 'Builder / Developer'],
  ['locality', 'Locality'],
  ['city', 'City'],
  ['address', 'Address'],
  ['price_range', 'Price Range'],
  ['super_builtup_area', 'Super Built-up Area'],
  ['carpet_area', 'Carpet Area'],
  ['bhk', 'BHK / Configurations'],
  ['floors', 'Floors'],
  ['units', 'Total Units'],
  ['possession_date', 'Possession Date'],
  ['rera_number', 'RERA Number'],
  ['amenities', 'Amenities'],
  ['listing_id', 'Listing ID'],
];

export const LivePropertyAnalysis: React.FC = () => {
  const [config, setConfig] = useState<any>(null);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [tab, setTab] = useState<'link' | 'picture'>('link');
  const [urlInput, setUrlInput] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [showPasteFallback, setShowPasteFallback] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Confirmation state
  const [jobId, setJobId] = useState<number | null>(null);
  const [extractedFields, setExtractedFields] = useState<Record<string, { value: any; quote: string | null; confidence: number }>>({});
  const [editableValues, setEditableValues] = useState<Record<string, string>>({});
  const [latitude, setLatitude] = useState<string>('');
  const [longitude, setLongitude] = useState<string>('');
  const [confirmed, setConfirmed] = useState(false);
  const [reportData, setReportData] = useState<any>(null);
  const [ledgerData, setLedgerData] = useState<any[]>([]);
  const [showSources, setShowSources] = useState(false);

  useEffect(() => {
    let cancelled = false;
    propertyAnalysisApi
      .getConfig()
      .then((cfg) => {
        if (!cancelled) {
          setConfig(cfg);
          setConfigLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setConfig(null);
          setConfigLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!configLoaded) {
    return (
      <div className="max-w-2xl mx-auto py-16 px-4 text-center">
        <h1 className="text-2xl font-bold text-slate-900 mb-3">Property analysis</h1>
        <p className="text-slate-600">Loading analysis workspace…</p>
      </div>
    );
  }

  const populateExtracted = (res: any) => {
    setJobId(res.job_id);
    const flds = res.extracted_fields || {};
    setExtractedFields(flds);
    const vals: Record<string, string> = {};
    for (const [key] of FIELD_LABELS) {
      const v = flds[key]?.value;
      vals[key] = Array.isArray(v) ? v.join(', ') : v != null ? String(v) : '';
    }
    setEditableValues(vals);
    setLatitude(res.latitude != null ? String(res.latitude) : '');
    setLongitude(res.longitude != null ? String(res.longitude) : '');
    setConfirmed(false);
  };

  const handleExtractLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setShowPasteFallback(false);
    setJobId(null);
    if (!/^https?:\/\//i.test(urlInput.trim())) {
      setErrorMsg('Please enter a valid http:// or https:// URL.');
      return;
    }
    setLoading(true);
    try {
      const res = await propertyAnalysisApi.extractLink(urlInput.trim());
      if (res.blocked) {
        setShowPasteFallback(true);
        setErrorMsg(res.message || "We couldn't read this page. Paste the text or upload a screenshot instead.");
      } else {
        populateExtracted(res);
      }
    } catch (err: any) {
      setShowPasteFallback(true);
      setErrorMsg(err?.response?.data?.detail || "We couldn't read this page. Paste the text or upload a screenshot instead.");
    } finally {
      setLoading(false);
    }
  };

  const handleExtractText = async () => {
    setErrorMsg(null);
    if (pastedText.trim().length < 20) {
      setErrorMsg('Please paste at least 20 characters of listing text.');
      return;
    }
    setLoading(true);
    try {
      const res = await propertyAnalysisApi.extractText(pastedText.trim(), urlInput.trim() || undefined);
      setShowPasteFallback(false);
      populateExtracted(res);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Text extraction failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const latNum = latitude.trim() ? Number(latitude) : null;
      const lonNum = longitude.trim() ? Number(longitude) : null;
      await propertyAnalysisApi.confirmDetails(jobId, {
        fields: editableValues,
        latitude: Number.isFinite(latNum) ? latNum : null,
        longitude: Number.isFinite(lonNum) ? lonNum : null,
      });
      setConfirmed(true);
      if (propertyAnalysisApi.runJob) {
        const runRes = await propertyAnalysisApi.runJob(jobId);
        setReportData(runRes.result || null);
        setLedgerData(runRes.evidence_ledger || []);
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Confirmation failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-8 px-4 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Property analysis</h1>
        <p className="text-sm text-slate-600 mt-1">
          Paste a property link to extract verifiable details, confirm the facts and map pin, and run web evidence analysis.
        </p>
      </div>

      <div className="flex border-b border-slate-200 gap-2">
        <button
          type="button"
          onClick={() => setTab('link')}
          className={`px-4 py-2 text-sm font-semibold border-b-2 cursor-pointer ${
            tab === 'link' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500'
          }`}
        >
          Paste a link
        </button>
        <button
          type="button"
          onClick={() => setTab('picture')}
          className={`px-4 py-2 text-sm font-semibold border-b-2 cursor-pointer ${
            tab === 'picture' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500'
          }`}
        >
          Upload a picture
        </button>
      </div>

      {tab === 'picture' && (
        <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-700 space-y-2">
          <p className="font-semibold text-slate-900">Upload a property picture or brochure screenshot</p>
          <p className="text-xs text-slate-600">
            {config?.vision_available
              ? 'Vision model is configured.'
              : 'Vision model (LLM_VISION_BASE_URL / LLM_VISION_MODEL) is not configured yet; use the Paste a link or Paste listing text option.'}
          </p>
        </div>
      )}

      {tab === 'link' && (
        <div className="space-y-4">
          <form onSubmit={handleExtractLink} className="p-5 bg-white rounded-xl border border-slate-200 space-y-3">
            <label htmlFor="live-property-url" className="block text-xs font-semibold text-slate-700">
              Property listing URL
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="live-property-url"
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/project-listing"
                className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
              <button
                type="submit"
                disabled={loading}
                aria-busy={loading}
                className="px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Reading…' : 'Analyse'}
              </button>
            </div>
          </form>

          {errorMsg && (
            <div role="alert" className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
              {errorMsg}
            </div>
          )}

          {showPasteFallback && (
            <div className="p-5 bg-white rounded-xl border border-slate-200 space-y-3">
              <label htmlFor="pasted-listing-text" className="block text-xs font-semibold text-slate-800">
                Paste listing text instead
              </label>
              <textarea
                id="pasted-listing-text"
                rows={5}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Paste the property description, price, RERA number, and possession details..."
                className="w-full p-2.5 rounded-lg border border-slate-300 text-sm"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExtractText}
                  disabled={loading}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                >
                  Extract from pasted text
                </button>
                <button
                  type="button"
                  onClick={() => setTab('picture')}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  Upload screenshot instead
                </button>
              </div>
            </div>
          )}

          {jobId && (
            <form onSubmit={handleConfirm} className="p-5 bg-white rounded-xl border border-slate-200 space-y-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Confirm extracted details</h2>
                <p className="text-xs text-slate-600">
                  Review and correct the extracted fields and map pin before running web searches. Fields without a verbatim quote were left blank.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {FIELD_LABELS.map(([key, label]) => {
                  const quote = extractedFields[key]?.quote;
                  return (
                    <div key={key} className="space-y-1">
                      <label htmlFor={`field-${key}`} className="block text-xs font-semibold text-slate-800">
                        {label}
                      </label>
                      <input
                        id={`field-${key}`}
                        type="text"
                        value={editableValues[key] || ''}
                        onChange={(e) => setEditableValues((prev) => ({ ...prev, [key]: e.target.value }))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                      />
                      <div className="text-[11px] text-slate-500">
                        {quote ? `Quote: "${quote}"` : 'Not found with verbatim quote'}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label htmlFor="pin-lat" className="block text-xs font-semibold text-slate-800 mb-1">
                    Map pin latitude
                  </label>
                  <input
                    id="pin-lat"
                    type="text"
                    value={latitude}
                    onChange={(e) => setLatitude(e.target.value)}
                    placeholder="e.g. 17.447"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="pin-lon" className="block text-xs font-semibold text-slate-800 mb-1">
                    Map pin longitude
                  </label>
                  <input
                    id="pin-lon"
                    type="text"
                    value={longitude}
                    onChange={(e) => setLongitude(e.target.value)}
                    placeholder="e.g. 78.318"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-800 hover:bg-teal-900 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {loading && (
                    <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" aria-hidden="true" />
                  )}
                  {loading ? 'Analysing…' : 'Analyse these details'}
                </button>
                {confirmed && !loading && (
                  <span className="text-xs font-semibold text-emerald-800" role="status">
                    Analysis complete.
                  </span>
                )}
              </div>

              {loading && (
                <div className="flex items-center gap-3 p-3.5 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-900" role="status">
                  <span className="inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-teal-700 border-t-transparent" aria-hidden="true" />
                  <span>
                    Searching web sources, checking nearby places (OpenStreetMap), air quality (Open-Meteo), and generating AI analysis…
                  </span>
                </div>
              )}
            </form>
          )}

          {reportData && (
            <div className="space-y-4">
              {reportData.header && (
                <div className="p-5 bg-white rounded-xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <h2 className="text-xl font-bold text-slate-900">{reportData.header.project_name}</h2>
                    {reportData.header.coverage && (
                      <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-800">
                        {reportData.header.coverage.level} coverage
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">{reportData.header.summary_line}</p>
                </div>
              )}

              {reportData.message && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
                  {reportData.message}
                </div>
              )}

              {(reportData.executive_summary || (reportData.key_highlights && reportData.key_highlights.length > 0)) && (
                <div className="p-5 bg-teal-50/70 rounded-xl border border-teal-200 space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-teal-900">AI Analysis Summary</div>
                  {reportData.executive_summary && (
                    <p className="text-sm text-slate-800 leading-relaxed">{reportData.executive_summary}</p>
                  )}
                  {Array.isArray(reportData.key_highlights) && reportData.key_highlights.length > 0 && (
                    <ul className="list-disc pl-5 space-y-1 text-xs text-slate-700">
                      {reportData.key_highlights.map((item: string, idx: number) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {reportData.extracted_values && (
                <div className="p-5 bg-white rounded-xl border border-slate-200 space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-700">Confirmed Property Details</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    {FIELD_LABELS.filter(([k]) => reportData.extracted_values[k]).map(([k, label]) => (
                      <div key={k} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                        <div className="text-[11px] text-slate-500">{label}</div>
                        <div className="font-semibold text-slate-900 mt-0.5">{String(reportData.extracted_values[k])}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {reportData.engine_numbers && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {reportData.engine_numbers.nearby_pois && (
                    <div className="p-5 bg-white rounded-xl border border-slate-200 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wider text-teal-800">Neighbourhood (5 km OSM)</span>
                        <span className="text-xs font-semibold text-slate-700">
                          {reportData.engine_numbers.nearby_pois.total_pois} places
                        </span>
                      </div>
                      <div className="space-y-2 text-xs">
                        {Object.entries(reportData.engine_numbers.nearby_pois.categories || {}).map(([cat, items]: [string, any]) => (
                          <div key={cat} className="border-t border-slate-100 pt-1.5">
                            <div className="font-semibold text-slate-800">{cat}</div>
                            <div className="text-slate-600">
                              {(items || []).slice(0, 3).map((p: any) => `${p.name} (${p.distance_km} km)`).join(' · ')}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {(reportData.engine_numbers.air || reportData.engine_numbers.terrain) && (
                    <div className="p-5 bg-white rounded-xl border border-slate-200 space-y-3">
                      <div className="text-xs font-bold uppercase tracking-wider text-teal-800">Air Quality &amp; Terrain</div>
                      {reportData.engine_numbers.air && (
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="p-2.5 rounded-lg bg-slate-50">
                            <div className="text-[11px] text-slate-500">7-day Median PM2.5</div>
                            <div className="font-semibold text-slate-900">{reportData.engine_numbers.air.median_pm2_5} µg/m³</div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-slate-50">
                            <div className="text-[11px] text-slate-500">P90 PM2.5 / PM10</div>
                            <div className="font-semibold text-slate-900">
                              {reportData.engine_numbers.air.p90_pm2_5} / {reportData.engine_numbers.air.median_pm10} µg/m³
                            </div>
                          </div>
                          {reportData.engine_numbers.air.cleanest_3h_window && (
                            <div className="p-2.5 rounded-lg bg-slate-50 col-span-2">
                              <div className="text-[11px] text-slate-500">Cleanest / Worst 3h Window</div>
                              <div className="font-semibold text-slate-900">
                                {reportData.engine_numbers.air.cleanest_3h_window.label} ({reportData.engine_numbers.air.cleanest_3h_window.average_pm2_5} µg/m³) vs{' '}
                                {reportData.engine_numbers.air.worst_3h_window?.label} ({reportData.engine_numbers.air.worst_3h_window?.average_pm2_5} µg/m³)
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                      {reportData.engine_numbers.terrain && (
                        <div className="p-2.5 rounded-lg bg-slate-50 text-xs">
                          <div className="text-[11px] text-slate-500">Site Elevation (Open-Elevation)</div>
                          <div className="font-semibold text-slate-900">
                            {reportData.engine_numbers.terrain.site_elevation_m} m ({reportData.engine_numbers.terrain.relative_elevation_delta_m >= 0 ? '+' : ''}
                            {reportData.engine_numbers.terrain.relative_elevation_delta_m} m vs 1 km ring)
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {(reportData.sections || []).map((sec: any) => (
                <div key={sec.id} className="p-5 bg-white rounded-xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-teal-800">{sec.title}</span>
                    {sec.status_chip && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 text-[11px] font-semibold">
                        {sec.status_chip}
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-bold text-slate-900">{sec.headline}</h3>
                  <p className="text-sm text-slate-700">{sec.body}</p>
                  {sec.changes_if && (
                    <p className="text-xs text-amber-900">
                      <strong>My view would change if:</strong> {sec.changes_if}
                    </p>
                  )}
                  <AdminFeedback
                    target={{
                      target_type: 'property_analysis_demo',
                      target_key: `live_pa:${jobId}:${sec.id}`,
                      module: 'property_analysis_live',
                      section: sec.id,
                      generated_by: 'llm',
                      content_snapshot: { headline: sec.headline, body: sec.body, changes_if: sec.changes_if },
                    }}
                  />
                </div>
              ))}

              {ledgerData.length > 0 && (
                <div className="p-4 bg-white rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setShowSources((v) => !v)}
                    className="text-xs font-semibold text-slate-800 underline cursor-pointer"
                  >
                    {showSources ? 'Hide sources' : `Sources (${ledgerData.length})`}
                  </button>
                  {showSources && (
                    <ul className="mt-3 space-y-2 text-xs text-slate-700">
                      {ledgerData.map((l) => (
                        <li key={l.id} className="p-2 rounded bg-slate-50 border border-slate-200">
                          <strong>{l.id}</strong> [{l.tier}]{' '}
                          <a href={l.url} target="_blank" rel="noreferrer" className="underline text-teal-800">
                            {l.domain}
                          </a>{' '}
                          ({l.date}): "{l.quote}"
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
