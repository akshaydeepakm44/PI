import React, { useEffect, useState } from 'react';
import { propertyAnalysisApi } from '../../services/api';
import { AdminFeedback } from '../admin/AdminFeedback';
import { MapPicker } from '../common/MapPicker';
import { CoverageReportCard, type CoverageReportData } from './CoverageReportCard';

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
  const [coverageReport, setCoverageReport] = useState<CoverageReportData | null>(null);
  const [showPasteFallback, setShowPasteFallback] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Confirmation & blocked-state fallback state
  const [jobId, setJobId] = useState<number | null>(null);
  const [extractedFields, setExtractedFields] = useState<Record<string, any>>({});
  const [editableValues, setEditableValues] = useState<Record<string, string>>({});
  const [latitude, setLatitude] = useState<string>('');
  const [longitude, setLongitude] = useState<string>('');
  const [mapPinLabel, setMapPinLabel] = useState<string | null>(null);
  const [mapPinConfirmed, setMapPinConfirmed] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [reportData, setReportData] = useState<any>(null);
  const [ledgerData, setLedgerData] = useState<any[]>([]);
  const [showSources, setShowSources] = useState(false);

  // Blocked-state & search-first fallback state
  const [blockedInfo, setBlockedInfo] = useState<any>(null);
  const [searchProject, setSearchProject] = useState('');
  const [searchLocality, setSearchLocality] = useState('');
  const [searchCity, setSearchCity] = useState('');
  const [searchBuilder, setSearchBuilder] = useState('');
  const [projectCandidates, setProjectCandidates] = useState<string[]>([]);
  const [sourcesChecked, setSourcesChecked] = useState<any[]>([]);
  const [ignoredCount, setIgnoredCount] = useState(0);
  const [relevantCount, setRelevantCount] = useState(0);
  const [readCount, setReadCount] = useState(0);
  const [waitingReviewDomains, setWaitingReviewDomains] = useState<string[]>([]);
  const [emptyReadState, setEmptyReadState] = useState(false);
  const [mapCenterLat, setMapCenterLat] = useState<number | null>(null);
  const [mapCenterLon, setMapCenterLon] = useState<number | null>(null);
  const [reconciliation, setReconciliation] = useState<any>(null);
  const [searchProgress, setSearchProgress] = useState<string[]>([]);
  const [searchUnavailable, setSearchUnavailable] = useState(false);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);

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
    setMapPinLabel(res.map_pin_label || (res.map_pin_source ? `Source: ${res.map_pin_source}` : 'Location not set'));
    setMapPinConfirmed(false);
    setSourcesChecked(res.sources_checked || []);
    setIgnoredCount(res.ignored_count || 0);
    setRelevantCount(res.relevant_count ?? (res.sources_checked || []).length);
    setReadCount(res.read_count ?? (res.sources_checked || []).filter((s: any) => s.status !== 'skipped').length);
    setWaitingReviewDomains(res.waiting_review_domains || []);
    setEmptyReadState(Boolean(res.empty_read_state) || ((res.sources_checked || []).length > 0 && (res.read_count ?? (res.sources_checked || []).filter((s: any) => s.status === 'read').length) === 0));
    setMapCenterLat(res.map_center_lat ?? null);
    setMapCenterLon(res.map_center_lon ?? null);
    setReconciliation(res.reconciliation || null);
    setCoverageReport(res.coverage || null);
    setProjectCandidates([]);
    setConfirmed(false);
  };

  const handleExtractLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setShowPasteFallback(false);
    setBlockedInfo(null);
    setSearchUnavailable(false);
    setSearchProgress([]);
    setSourcesChecked([]);
    setReconciliation(null);
    setProjectCandidates([]);
    setJobId(null);
    if (!/^https?:\/\//i.test(urlInput.trim())) {
      setErrorMsg('Please enter a valid http:// or https:// URL.');
      return;
    }
    setLoading(true);
    try {
      const res = await propertyAnalysisApi.extractLink(urlInput.trim());
      if (res.blocked || res.status === 'page_not_readable') {
        setShowPasteFallback(true);
        setBlockedInfo(res);
        setSearchProject(res.proposed_project_name || '');
        setSearchLocality(res.proposed_locality || '');
        setSearchCity(res.proposed_city || '');
        if (res.latitude != null && res.longitude != null) {
          setMapCenterLat(Number(res.latitude));
          setMapCenterLon(Number(res.longitude));
        }
        setErrorMsg(res.message || "This site doesn't allow us to read its pages automatically. We can still look for this project on other public sources, or you can paste or upload the listing.");
      } else {
        populateExtracted(res);
      }
    } catch (err: any) {
      if (err?.response?.status === 401) {
        setErrorMsg('Your session expired, please sign in again');
        return;
      }
      setShowPasteFallback(true);
      setErrorMsg(err?.response?.data?.detail || "This site doesn't allow us to read its pages automatically.");
    } finally {
      setLoading(false);
    }
  };

  const handleExtractText = async () => {
    setErrorMsg(null);
    const trimmed = pastedText.trim();
    if (/^https?:\/\/\S+$/i.test(trimmed)) {
      setErrorMsg('You pasted a URL. Paste the actual listing text copied from the page, or click "Find details from other sources" below.');
      return;
    }
    if (trimmed.length < 20) {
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

  const handleExtractPdf = async () => {
    if (!pdfFile) {
      setErrorMsg('Please choose a PDF file first.');
      return;
    }
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await propertyAnalysisApi.extractPdf(pdfFile, urlInput.trim() || undefined);
      setShowPasteFallback(false);
      populateExtracted(res);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'PDF extraction failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleExtractScreenshot = async () => {
    if (!screenshotFile) {
      setErrorMsg('Please choose a PNG or JPG screenshot first.');
      return;
    }
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await propertyAnalysisApi.extractScreenshot(screenshotFile, urlInput.trim() || undefined);
      setShowPasteFallback(false);
      populateExtracted(res);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Screenshot extraction failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSearchOtherSources = async (selectedProject?: string, includeExtended: boolean = false) => {
    const proj = (selectedProject || searchProject).trim();
    const loc = searchLocality.trim();
    const cityVal = searchCity.trim();
    if (proj.length < 2 || (!selectedProject && !blockedInfo?.proposed_project_name && !loc && !cityVal)) {
      setErrorMsg('Please enter Project name and at least Locality or City before searching.');
      return;
    }
    setErrorMsg(null);
    setSearchUnavailable(false);
    setEmptyReadState(false);
    setSearchProgress([
      'Searching allowed public sources…',
      'Reading allowed pages and verifying quotes…',
    ]);
    setLoading(true);
    try {
      const res = await propertyAnalysisApi.searchSources({
        project_name: proj,
        locality: searchLocality.trim() || undefined,
        city: searchCity.trim() || undefined,
        builder: searchBuilder.trim() || undefined,
        selected_project: selectedProject,
        source_url: urlInput.trim() || undefined,
        job_id: blockedInfo?.job_id ?? jobId,
        include_extended: includeExtended,
      });
      if (res.status === 'search_unavailable') {
        setSearchUnavailable(true);
        setSearchProgress(['Web search unavailable']);
        setErrorMsg(res.message || 'Web search is not available right now');
      } else if (res.status === 'multiple_projects_found') {
        setProjectCandidates(res.project_candidates || []);
        setSourcesChecked(res.sources_checked || []);
        setSearchProgress((prev) => [...prev, 'Multiple matching projects found — choose one below']);
        setErrorMsg(res.message || 'Multiple projects matched. Please choose one below.');
      } else {
        setSearchProgress([
          'Searched allowed public sources',
          'Read allowed sources & verified quotes',
          'Merged fields & built reconciliation',
        ]);
        setShowPasteFallback(false);
        populateExtracted(res);
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Searching other sources failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobId) return;
    if (latitude.trim() && longitude.trim() && !mapPinConfirmed) {
      setErrorMsg('Please confirm the map pin location on the draggable map before continuing.');
      return;
    }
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
              : 'Picture analysis is not available yet. For text-heavy screenshots, use the screenshot OCR upload under Paste a link.'}
          </p>
        </div>
      )}

      {config && config.web_available === false && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium" role="status">
          Web analysis is not available yet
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
            <div className="p-5 bg-white rounded-xl border border-slate-200 space-y-5" data-testid="blocked-state-panel">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-900">
                  This site doesn't allow us to read its pages automatically.
                </h2>
                <p className="text-xs text-slate-600">
                  We can still look for this project on other public sources, or you can paste or upload the listing below (labelled <strong>from content you provided (unverified)</strong>).
                </p>
              </div>

              {/* Search-first fallback at the top so it is immediately visible */}
              <div className="space-y-3 pt-3 border-t border-slate-100">
                <div>
                  <div className="text-xs font-semibold text-slate-800">
                    Find details from other sources
                  </div>
                  {(blockedInfo?.proposed_project_name || blockedInfo?.proposed_locality || blockedInfo?.proposed_city) && (
                    <div className="text-[11px] text-amber-800 mt-0.5">
                      Prefilled <span className="italic">{blockedInfo?.proposed_project_label || 'From the link (not read from the page)'}</span>
                      {blockedInfo?.proposed_split_uncertain ? ' — Please confirm or edit the split below.' : ''}
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                      Project name {blockedInfo?.proposed_project_name ? <span className="italic font-normal text-amber-800">· Prefilled from URL slug</span> : null}
                    </label>
                    <input
                      aria-label="Project name for search"
                      type="text"
                      value={searchProject}
                      onChange={(e) => setSearchProject(e.target.value)}
                      placeholder="Project name (e.g. MVV and GV The Grand)"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                      Locality {blockedInfo?.proposed_locality ? <span className="italic font-normal text-amber-800">· Prefilled from URL slug</span> : null}
                    </label>
                    <input
                      aria-label="Locality for search"
                      type="text"
                      value={searchLocality}
                      onChange={(e) => setSearchLocality(e.target.value)}
                      placeholder="Locality (e.g. Madhurawada)"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                      City {blockedInfo?.proposed_city ? <span className="italic font-normal text-amber-800">· Prefilled from URL slug</span> : null}
                    </label>
                    <input
                      aria-label="City for search"
                      type="text"
                      value={searchCity}
                      onChange={(e) => setSearchCity(e.target.value)}
                      placeholder="City (e.g. Visakhapatnam)"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                      Builder (optional)
                    </label>
                    <input
                      aria-label="Builder for search"
                      type="text"
                      value={searchBuilder}
                      onChange={(e) => setSearchBuilder(e.target.value)}
                      placeholder="Builder (optional)"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleSearchOtherSources()}
                  disabled={loading}
                  className="px-4 py-2 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {loading ? 'Searching…' : 'Find details from other sources'}
                </button>

                {searchProgress.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-700 space-y-1" data-testid="search-progress-steps">
                    <div className="font-semibold text-slate-800">Progress</div>
                    {searchProgress.map((step, i) => (
                      <div key={i}>• {step}</div>
                    ))}
                  </div>
                )}

                {searchUnavailable && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    Web search is not available right now. Use Paste listing text, PDF upload, or Screenshot upload below.
                  </div>
                )}

                {projectCandidates.length > 0 && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-2">
                    <div className="text-xs font-semibold text-amber-900">
                      Multiple projects matched. Choose one:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {projectCandidates.map((cand) => (
                        <button
                          key={cand}
                          type="button"
                          onClick={() => handleSearchOtherSources(cand)}
                          className="px-3 py-1 rounded-lg bg-white border border-amber-300 text-xs font-semibold text-slate-900 hover:bg-amber-100 cursor-pointer"
                        >
                          {cand}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 1. Paste listing text */}
              <div className="space-y-2 pt-3 border-t border-slate-100">
                <label htmlFor="pasted-listing-text" className="block text-xs font-semibold text-slate-800">
                  1. Paste the listing text
                </label>
                <textarea
                  id="pasted-listing-text"
                  rows={4}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="Copy and paste the actual listing text from the page (description, price, RERA number, possession)..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-sm"
                />
                <button
                  type="button"
                  onClick={handleExtractText}
                  disabled={loading}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Extract from pasted text
                </button>
              </div>

              {/* 2. Upload the page as PDF & 3. Upload screenshots */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
                <div className="space-y-2">
                  <label htmlFor="upload-page-pdf" className="block text-xs font-semibold text-slate-800">
                    2. Upload the page as PDF
                  </label>
                  <input
                    id="upload-page-pdf"
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
                    className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-slate-300 file:text-xs file:font-semibold file:bg-slate-50"
                  />
                  <button
                    type="button"
                    onClick={handleExtractPdf}
                    disabled={loading || !pdfFile}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 cursor-pointer disabled:opacity-50"
                  >
                    Extract from PDF
                  </button>
                </div>

                <div className="space-y-2">
                  <label htmlFor="upload-page-screenshot" className="block text-xs font-semibold text-slate-800">
                    3. Upload screenshots
                  </label>
                  <input
                    id="upload-page-screenshot"
                    type="file"
                    accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                    onChange={(e) => setScreenshotFile(e.target.files?.[0] || null)}
                    className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-slate-300 file:text-xs file:font-semibold file:bg-slate-50"
                  />
                  <button
                    type="button"
                    onClick={handleExtractScreenshot}
                    disabled={loading || !screenshotFile}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 cursor-pointer disabled:opacity-50"
                  >
                    Extract from screenshot
                  </button>
                </div>
              </div>
            </div>
          )}

          {jobId && (
            <form onSubmit={handleConfirm} className="p-5 bg-white rounded-xl border border-slate-200 space-y-4">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Confirm extracted details</h2>
                  <p className="text-xs text-slate-600">
                    Review and correct the extracted fields and map pin before running web searches. Fields without a verbatim quote were left blank.
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-800">
                  {FIELD_LABELS.filter(([k]) => Boolean((editableValues[k] || '').trim())).length} of 15 fields filled
                </span>
              </div>
              {emptyReadState && sourcesChecked.length > 0 && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-3" data-testid="empty-read-panel">
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-amber-950">
                      We found {sourcesChecked.length} relevant pages, but we can&apos;t read them yet
                    </h3>
                    <p className="text-xs text-amber-900">
                      Domains found:{' '}
                      <span className="font-mono font-semibold">
                        {Array.from(new Set(sourcesChecked.map((s) => s.domain).filter(Boolean))).join(', ')}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href="/admin/sources"
                      className="px-3 py-1.5 rounded-lg bg-amber-900 text-white text-xs font-semibold"
                    >
                      Ask an admin to review these sites
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPasteFallback(true);
                        document.getElementById('pasted-listing-text')?.focus();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white border border-amber-400 text-amber-950 text-xs font-semibold cursor-pointer"
                    >
                      Paste the listing text
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPasteFallback(true);
                        document.getElementById('upload-page-pdf')?.focus();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white border border-amber-400 text-amber-950 text-xs font-semibold cursor-pointer"
                    >
                      Upload the page as PDF or screenshots
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPasteFallback(true);
                        document.getElementById('upload-page-pdf')?.focus();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white border border-amber-400 text-amber-950 text-xs font-semibold cursor-pointer"
                    >
                      Upload the builder&apos;s brochure
                    </button>
                  </div>
                </div>
              )}

              <div>
                {sourcesChecked.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {sourcesChecked.map((s, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] text-slate-700">
                        <span>{s.domain}</span>
                        <span>·</span>
                        <span>{s.date}</span>
                        <span>·</span>
                        <span className="font-semibold">{s.tier}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {FIELD_LABELS.map(([key, label]) => {
                  const meta = extractedFields[key] || {};
                  const quote = meta.quote;
                  const sourceLabel = meta.source_label;
                  const sourceDomain = meta.source_domain;
                  const sourceDate = meta.source_date;
                  const sourceTier = meta.source_tier;
                  const areaType = meta.area_type;
                  const unconfirmedDate = key === 'possession_date' && meta.unconfirmed_date;
                  const alternatives = Array.isArray(meta.alternatives) ? meta.alternatives : [];
                  return (
                    <div key={key} className="space-y-1 p-2.5 rounded-lg border border-slate-100 bg-slate-50/40">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <label htmlFor={`field-${key}`} className="block text-xs font-semibold text-slate-800">
                          {label}
                        </label>
                        {sourceLabel && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10px] font-medium text-indigo-800">
                            {sourceLabel}
                            {sourceDomain ? ` · ${sourceDomain}` : ''}
                            {sourceDate ? ` · ${sourceDate}` : ''}
                            {sourceTier ? ` (${sourceTier})` : ''}
                          </span>
                        )}
                      </div>
                      <input
                        id={`field-${key}`}
                        type="text"
                        value={editableValues[key] || ''}
                        onChange={(e) => setEditableValues((prev) => ({ ...prev, [key]: e.target.value }))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                      />
                      <div className="text-[11px] text-slate-500">
                        {quote ? `Quote: "${quote}"` : 'Not found with verbatim quote'}
                      </div>
                      {(key === 'super_builtup_area' || key === 'carpet_area') && meta.value && (
                        <div className="text-[11px] text-slate-600">
                          Area type: <span className="font-semibold">{areaType || 'not stated'}</span>
                        </div>
                      )}
                      {unconfirmedDate && (
                        <div className="text-[11px] font-semibold text-amber-700">
                          unconfirmed: is this the possession date?
                        </div>
                      )}
                      {alternatives.length > 0 && (
                        <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded p-2 space-y-1.5">
                          <div className="font-semibold">Other sources disagree:</div>
                          <div className="grid grid-cols-1 gap-1.5">
                            {alternatives.map((alt: any, idx: number) => (
                              <div key={idx} className="flex items-center justify-between gap-2 bg-white p-1.5 rounded border border-amber-200">
                                <div>
                                  <span className="font-semibold">{String(alt.value)}</span>{' '}
                                  <span className="text-slate-500">({alt.domain}, {alt.date}, {alt.tier})</span>
                                  <div className="text-[10px] text-slate-600">&ldquo;{alt.quote}&rdquo;</div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setEditableValues((prev) => ({ ...prev, [key]: String(alt.value) }))}
                                  className="px-2 py-1 rounded bg-amber-100 hover:bg-amber-200 text-amber-950 font-semibold text-[10px] shrink-0 cursor-pointer"
                                >
                                  Use this
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {(sourcesChecked.length > 0 || ignoredCount > 0 || waitingReviewDomains.length > 0) && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2" data-testid="sources-checked-panel">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="text-xs font-semibold text-slate-800">Sources checked</div>
                    <div className="text-[11px] font-medium text-slate-600">
                      {relevantCount} relevant pages found, {readCount} read, {waitingReviewDomains.length} waiting for review
                    </div>
                  </div>
                  {waitingReviewDomains.length > 0 && (
                    <div className="p-2 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900" data-testid="waiting-review-banner">
                      We found {waitingReviewDomains.length} relevant pages on sites we haven&apos;t reviewed yet:{' '}
                      <span className="font-mono font-semibold">{waitingReviewDomains.join(', ')}</span>
                    </div>
                  )}
                  <div className="space-y-1 text-[11px]">
                    {[...sourcesChecked]
                      .sort((a, b) => (a.status === 'read' ? -1 : 1) - (b.status === 'read' ? -1 : 1))
                      .map((s: any, idx: number) => (
                      <div key={idx} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1 last:border-0 last:pb-0">
                        <div className="text-slate-700">
                          <span className="font-semibold">{s.domain}</span>
                          {s.title ? ` · ${s.title}` : ''}
                          {s.date ? ` · ${s.date}` : ''}
                          {s.tier ? ` (${s.tier})` : ''}
                        </div>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${s.status === 'skipped' ? 'bg-slate-200 text-slate-700' : 'bg-emerald-100 text-emerald-800'}`}>
                          {s.status === 'skipped' ? `skipped: ${s.reason || 'not allowed'}` : 'read'}
                        </span>
                      </div>
                    ))}
                  </div>
                  {ignoredCount > 0 && (
                    <details className="text-[11px] text-slate-500 pt-1">
                      <summary className="cursor-pointer font-medium">
                        {ignoredCount} results ignored as not about this project
                      </summary>
                      <p className="mt-1 text-[10px]">
                        These search results did not match both the project name and locality/city/builder, so they were never fetched.
                      </p>
                    </details>
                  )}
                </div>
              )}

              {reconciliation && Array.isArray(reconciliation.rows) && reconciliation.rows.some((r: any) => r.sources?.length > 0) && (
                <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-2" data-testid="reconciliation-panel">
                  <div className="text-xs font-bold text-slate-900">Source reconciliation</div>
                  {Array.isArray(reconciliation.impossible_flags) && reconciliation.impossible_flags.length > 0 && (
                    <div className="p-2 rounded bg-rose-50 border border-rose-200 text-[11px] text-rose-800 space-y-0.5">
                      {reconciliation.impossible_flags.map((flag: string, i: number) => (
                        <div key={i}>Flag: {flag}</div>
                      ))}
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full text-[11px] text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-1 pr-2">Metric</th>
                          <th className="py-1 pr-2">Per-source values</th>
                          <th className="py-1">Spread</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reconciliation.rows.filter((r: any) => r.sources?.length > 0).map((r: any) => (
                          <tr key={r.key} className="border-b border-slate-100 last:border-0">
                            <td className="py-1.5 pr-2 font-semibold text-slate-800">{r.label}</td>
                            <td className="py-1.5 pr-2 text-slate-700">
                              {r.sources.map((s: any, idx: number) => (
                                <span key={idx} className="inline-block mr-2">
                                  <strong>{String(s.value)}</strong> ({s.domain}, {s.date})
                                </span>
                              ))}
                            </td>
                            <td className="py-1.5 text-slate-600">{r.spread || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {coverageReport && (
                <CoverageReportCard
                  coverage={coverageReport}
                  onSearchMoreDetails={() => handleSearchOtherSources(undefined, true)}
                  onFillField={(key, val) => {
                    setEditableValues((prev) => ({ ...prev, [key]: val }));
                    setCoverageReport((prev) => {
                      if (!prev) return prev;
                      let newlyFilled = 0;
                      const nextGroups = prev.groups.map((g) => {
                        let gFilled = g.filled_count;
                        const nextFields = g.fields.map((f) => {
                          if (f.key !== key) return f;
                          if (f.status !== 'found' && f.status !== 'conflict') {
                            newlyFilled = 1;
                            gFilled += 1;
                          }
                          return {
                            ...f,
                            status: 'found' as const,
                            value: val,
                            source_domain: 'manual_entry',
                          };
                        });
                        return { ...g, filled_count: gFilled, fields: nextFields };
                      });
                      const nextFilledCount = prev.filled_count + newlyFilled;
                      return {
                        ...prev,
                        filled_count: nextFilledCount,
                        summary_label: `${nextFilledCount} of ${prev.total_count} fields filled`,
                        groups: nextGroups,
                      };
                    });
                  }}
                />
              )}

              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-800">Map pin location</div>
                    <div className="text-[11px] text-slate-600">
                      Source: <span className="font-semibold">{mapPinLabel || 'Not set — search or drag pin below'}</span>
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mapPinConfirmed}
                      onChange={(e) => setMapPinConfirmed(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Confirm map pin on draggable map
                  </label>
                </div>

                <MapPicker
                  latitude={latitude ? Number(latitude) : null}
                  longitude={longitude ? Number(longitude) : null}
                  centerLat={mapCenterLat}
                  centerLng={mapCenterLon}
                  hasPin={Boolean(latitude && longitude)}
                  height="240px"
                  onChange={(latVal, lngVal) => {
                    setLatitude(String(latVal));
                    setLongitude(String(lngVal));
                    setMapPinLabel('User-selected map pin');
                    setMapPinConfirmed(true);
                  }}
                />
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

              {reconciliation && Array.isArray(reconciliation.rows) && reconciliation.rows.some((r: any) => r.sources?.length > 0) && (
                <div className="p-5 bg-white rounded-xl border border-slate-200 space-y-2.5" data-testid="report-reconciliation-panel">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-700">Reconciliation across sources</div>
                  {Array.isArray(reconciliation.impossible_flags) && reconciliation.impossible_flags.length > 0 && (
                    <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-0.5">
                      {reconciliation.impossible_flags.map((flag: string, i: number) => (
                        <div key={i}>Flag: {flag}</div>
                      ))}
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-1.5 pr-3">Metric</th>
                          <th className="py-1.5 pr-3">Per-source values &amp; dates</th>
                          <th className="py-1.5">Spread</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reconciliation.rows.filter((r: any) => r.sources?.length > 0).map((r: any) => (
                          <tr key={r.key} className="border-b border-slate-100 last:border-0">
                            <td className="py-1.5 pr-3 font-semibold text-slate-800">{r.label}</td>
                            <td className="py-1.5 pr-3 text-slate-700">
                              {r.sources.map((s: any, idx: number) => (
                                <span key={idx} className="inline-block mr-3">
                                  <strong>{String(s.value)}</strong> ({s.domain}, {s.date})
                                </span>
                              ))}
                            </td>
                            <td className="py-1.5 text-slate-600">{r.spread || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {coverageReport && (
                <CoverageReportCard
                  coverage={coverageReport}
                  onSearchMoreDetails={() => handleSearchOtherSources(undefined, true)}
                  onFillField={(key, val) => {
                    setEditableValues((prev) => ({ ...prev, [key]: val }));
                    setCoverageReport((prev) => {
                      if (!prev) return prev;
                      let newlyFilled = 0;
                      const nextGroups = prev.groups.map((g) => {
                        let gFilled = g.filled_count;
                        const nextFields = g.fields.map((f) => {
                          if (f.key !== key) return f;
                          if (f.status !== 'found' && f.status !== 'conflict') {
                            newlyFilled = 1;
                            gFilled += 1;
                          }
                          return {
                            ...f,
                            status: 'found' as const,
                            value: val,
                            source_domain: 'manual_entry',
                          };
                        });
                        return { ...g, filled_count: gFilled, fields: nextFields };
                      });
                      const nextFilledCount = prev.filled_count + newlyFilled;
                      return {
                        ...prev,
                        filled_count: nextFilledCount,
                        summary_label: `${nextFilledCount} of ${prev.total_count} fields filled`,
                        groups: nextGroups,
                      };
                    });
                  }}
                />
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
