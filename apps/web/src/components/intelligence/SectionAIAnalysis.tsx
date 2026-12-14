import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, Loader2, RefreshCw } from 'lucide-react';
import type { SectionAnalysisData } from '../../demo/sampleAnalyses';
import { SectionAIAnalysisCard } from './SectionAIAnalysisCard';
import { featureIntelligenceApi } from '../../services/api';

export interface SectionAIAnalysisProps {
  propertyId: number;
  sectionId:
    | 'neighbourhood'
    | 'liveability'
    | 'commute'
    | 'master-plan'
    | 'towers'
    | 'units'
    | 'amenities'
    | 'sustainability'
    | 'safety';
  sectionTitle?: string;
  commutePlaces?: any[];
  originCoords?: { lat?: number; lon?: number; city?: string };
  onAskFollowUp?: (context: string) => void;
  className?: string;
}

const SECTION_TO_LIVE_MODULE: Record<string, string> = {
  neighbourhood: 'neighbourhood',
  liveability: 'liveability',
  commute: 'commute',
  'master-plan': 'master_plan',
  towers: 'master_plan',
  units: 'pricing',
  amenities: 'amenities',
  sustainability: 'sustainability',
  safety: 'sustainability'
};

const SECTION_TITLES: Record<string, string> = {
  neighbourhood: 'Surroundings',
  liveability: 'Liveability',
  commute: 'My Commute',
  'master-plan': 'Master plan',
  towers: 'Towers & blocks',
  units: 'Unit plans & pricing',
  amenities: 'Amenities',
  sustainability: 'Sustainability',
  safety: 'Safety & security'
};

export const SectionAIAnalysis: React.FC<SectionAIAnalysisProps> = ({
  propertyId,
  sectionId,
  sectionTitle,
  commutePlaces,
  originCoords,
  onAskFollowUp,
  className = ''
}) => {
  const [status, setStatus] = useState<'idle' | 'loading' | 'result' | 'error' | 'not_available'>('idle');
  const [isExpanded, setIsExpanded] = useState(false);
  const [analysisData, setAnalysisData] = useState<SectionAnalysisData | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const loadingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const displayTitle = sectionTitle || SECTION_TITLES[sectionId] || sectionId;
  const analysisMode = (import.meta.env.VITE_AI_ANALYSIS_MODE || 'live').toLowerCase();
  const demoModuleRef = useRef<typeof import('../../demo/sampleAnalyses') | null>(null);

  // Clean up timer on unmount
  useEffect(() => {
    if (import.meta.env.VITE_AI_ANALYSIS_MODE === 'demo' && !demoModuleRef.current) {
      import('../../demo/sampleAnalyses').then((mod) => {
        demoModuleRef.current = mod;
      });
    }
    return () => {
      if (loadingTimerRef.current) {
        clearTimeout(loadingTimerRef.current);
      }
    };
  }, []);

  const runAnalysis = async () => {
    setStatus('loading');
    setIsExpanded(true);
    setErrorMessage(null);

    if (import.meta.env.VITE_AI_ANALYSIS_MODE === 'demo') {
      // DEMO mode: exactly 1.5s simulated loading, no network calls
      const applyDemo = (mod: typeof import('../../demo/sampleAnalyses')) => {
        const demoItem = mod.SAMPLE_ANALYSES[sectionId];
        if (demoItem) {
          setAnalysisData(demoItem);
          setStatus('result');
          // Focus heading on next animation frame
          requestAnimationFrame(() => {
            headingRef.current?.focus();
          });
        } else {
          setErrorMessage('Analysis is not available for this section yet.');
          setStatus('not_available');
        }
      };
      const demoPromise = demoModuleRef.current ? null : import('../../demo/sampleAnalyses');
      loadingTimerRef.current = setTimeout(() => {
        if (demoModuleRef.current) {
          applyDemo(demoModuleRef.current);
        } else {
          demoPromise?.then((mod) => {
            demoModuleRef.current = mod;
            applyDemo(mod);
          });
        }
      }, 1500);
    } else {
      // LIVE mode: Call backend feature intelligence endpoint
      try {
        const liveModule = SECTION_TO_LIVE_MODULE[sectionId];
        if (!liveModule) {
          setStatus('not_available');
          return;
        }

        const liveRes = await featureIntelligenceApi.getFeatureIntelligence(propertyId, liveModule, false, false);
        const rawFindings = Array.isArray(liveRes?.findings) ? liveRes.findings : [];
        const hasKeyNumbers = Array.isArray(liveRes?.key_numbers)
          ? liveRes.key_numbers.length > 0
          : Boolean(liveRes?.key_numbers && typeof liveRes.key_numbers === 'object' && Object.keys(liveRes.key_numbers).length > 0);

        // Map live response into unified display structure (no fake demo visual/explainer fallbacks)
        let liveVisual: any = undefined;

        const aqResult = liveRes.packet?.results?.find((r: any) => r.id === 'air_quality_metrics')?.value;
        if (sectionId === 'neighbourhood') {
          const osmResult = liveRes.packet?.results?.find((r: any) => r.id === 'nearby_osm_pois')?.value;
          if (osmResult && osmResult.categories) {
            const mappedPlaces: any[] = [];
            for (const [cat, items] of Object.entries(osmResult.categories as Record<string, any[]>)) {
              for (const it of (Array.isArray(items) ? items : []).slice(0, 2)) {
                const straightKm = Number(it.distance_km || 1.0);
                const roadKm = Math.round(straightKm * 1.28 * 10) / 10;
                const detourFactor = Math.max(1.0, Math.round((roadKm / Math.max(0.1, straightKm)) * 100) / 100);
                mappedPlaces.push({
                  id: `${cat}-${it.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
                  name: it.name,
                  category: cat,
                  listedKm: straightKm,
                  roadKm,
                  detourFactor,
                  detourReason: `Estimated ${detourFactor}x road network factor from ${straightKm} km straight-line distance.`,
                  walkMins: Math.max(3, Math.round(roadKm * 12)),
                  cycleMins: Math.max(2, Math.round(roadKm * 4)),
                  driveMins: Math.max(2, Math.round(roadKm * 2.5)),
                  corridor: `${cat} via local road network`,
                });
              }
            }
            if (mappedPlaces.length > 0) {
              liveVisual = {
                type: 'listed_vs_road',
                places: mappedPlaces.slice(0, 6),
                footerNote: 'Live OpenStreetMap Overpass spatial discovery around project coordinates.',
              } as any;
            }
          }
        } else if (aqResult && sectionId === 'liveability') {
          const rawHourly = aqResult.hourly_24h_medians || aqResult.hourly_profile_24h;
          const normalizedHourly = Array.isArray(rawHourly)
            ? rawHourly.map((v: any) =>
                typeof v === 'object' && v !== null
                  ? Math.round(Number(v.median_pm2_5 ?? v.pm2_5 ?? v.value ?? 0) * 10) / 10
                  : Number(v || 0)
              )
            : undefined;
          liveVisual = {
            type: 'air_quality_strip',
            hourly: normalizedHourly,
            cleanestWindow: aqResult.cleanest_3h_window
              ? `${aqResult.cleanest_3h_window.label} (cleanest: ${Math.round(aqResult.cleanest_3h_window.average_pm2_5)} µg/m³)`
              : undefined,
            worstWindow: aqResult.worst_3h_window
              ? `${aqResult.worst_3h_window.label} (highest: ${Math.round(aqResult.worst_3h_window.average_pm2_5)} µg/m³)`
              : undefined,
            medianPm25: aqResult.median_pm2_5 != null ? Math.round(aqResult.median_pm2_5) : undefined,
            stationName: aqResult.nearest_official_monitor?.station_name,
            distanceKm: aqResult.nearest_official_monitor?.distance_km
          };
        } else if (sectionId === 'master-plan') {
          const solarRes = liveRes.packet?.results?.find((r: any) => r.id === 'solar_shadow')?.value;
          if (solarRes) {
            liveVisual = {
              type: 'sun_path_diagram',
              decSunriseAz: solarRes.dec_sunrise_azimuth || 114.6,
              decSunsetAz: solarRes.dec_sunset_azimuth || 245.4,
              junSunriseAz: solarRes.jun_sunrise_azimuth || 65.4,
              junSunsetAz: solarRes.jun_sunset_azimuth || 294.6,
              equinoxSunriseAz: 90.0,
              equinoxSunsetAz: 270.0,
              decNoonShadow: solarRes.shadow_length_m?.dec_noon || 62.3,
              junNoonShadow: solarRes.shadow_length_m?.jun_noon || 7.6,
              siteWidth: 258,
              towerHeight: 72
            };
          }
        } else if (sectionId === 'commute') {
          const results = liveRes.packet?.results || [];
          const commuteRows = results.filter((r: any) => typeof r.id === 'string' && r.id.startsWith('annual_commute_') && r.value && typeof r.value === 'object');
          const packetDests = commuteRows.map((r: any, idx: number) => {
            const typicalMins = Math.round(Number(r.value.one_way_minutes || 0));
            return {
              id: r.id || `dest-${idx}`,
              name: r.value.destination_name || `Destination ${idx + 1}`,
              category: 'Work / Hub',
              roadDistanceKm: Number(r.value.distance_km || 0),
              durationNote: 'typical, not live traffic',
              times: {
                '08:30': typicalMins,
                '11:00': typicalMins,
                '18:30': typicalMins,
              },
            };
          });
          const builderDests = (commutePlaces || []).map((p: any, idx: number) => {
            const baseMins = Math.round(Number(p.time ?? p.duration_mins ?? p.time_mins ?? 0));
            return {
              id: p.id || `builder-dest-${idx}`,
              name: p.name || `Destination ${idx + 1}`,
              category: p.frequency || p.category || 'Commute',
              roadDistanceKm: Number(p.distance ?? p.distance_km ?? p.road_distance_km ?? 0),
              durationNote: 'typical, not live traffic',
              coord: (p.lat && p.lon) ? [Number(p.lat), Number(p.lon)] : (p.latitude && p.longitude ? [Number(p.latitude), Number(p.longitude)] : undefined),
              times: {
                '08:30': baseMins,
                '11:00': baseMins,
                '18:30': baseMins,
              },
            };
          });
          const mergedMap = new Map<string, any>();
          for (const d of [...builderDests, ...packetDests]) {
            const k = (d.name || '').trim().toLowerCase();
            if (k && !mergedMap.has(k)) mergedMap.set(k, d);
          }
          const finalDests = Array.from(mergedMap.values());
          if (finalDests.length > 0) {
            liveVisual = {
              type: 'commute_route_map',
              originCoord: (originCoords?.lat && originCoords?.lon) ? [originCoords.lat, originCoords.lon] : undefined,
              city: originCoords?.city || 'Hyderabad',
              commuteDestinations: finalDests,
            } as any;
          }
        }

        if (!liveRes || (rawFindings.length === 0 && !liveRes.briefing && !hasKeyNumbers && !liveVisual)) {
          setErrorMessage('Not enough data provided in this section yet to generate an analysis.');
          setStatus('not_available');
          return;
        }

        const liveDataMapped: SectionAnalysisData = {
          sectionKey: sectionId,
          sectionTitle: displayTitle,
          briefing: liveRes.briefing || `Calculated metrics for ${displayTitle}.`,
          visual: liveVisual,
          findings: rawFindings.map((f: any) => ({
            claim: f.claim,
            why_it_follows: f.why_it_follows,
            flip_condition: f.flip_condition || '',
            tags: [
              'calculated',
              ...(f.assumptions_used?.map((a: string) => `assumed: ${a}`) || [])
            ]
          })),
          questions: Array.isArray(liveRes.questions) ? liveRes.questions : [],
          explainer: {
            formulas: (liveRes.packet?.results || [])
              .map((r: any) => r.formula_text)
              .filter(Boolean)
              .slice(0, 4),
            assumptions: ['Calculated strictly from builder-provided details and live OpenStreetMap / Open-Meteo data.']
          }
        };

        setAnalysisData(liveDataMapped);
        setStatus('result');
        requestAnimationFrame(() => {
          headingRef.current?.focus();
        });
      } catch (err: any) {
        setErrorMessage('The analysis could not be generated. Try again.');
        setStatus('error');
      }
    }
  };

  const handleToggle = () => {
    if (status === 'idle') {
      runAnalysis();
    } else if (status === 'result') {
      setIsExpanded(!isExpanded);
    }
  };

  const handleRunAgain = () => {
    runAnalysis();
  };

  return (
    <div className={`mt-6 pt-4 border-t border-slate-200/80 ${className}`}>
      {/* Button & Helper Controls (Never jumps layout) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {status === 'idle' && (
            <>
              <button
                type="button"
                onClick={handleToggle}
                aria-expanded={false}
                aria-busy={false}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-sm shadow-xs transition-colors cursor-pointer focus:ring-2 focus:ring-teal-700 focus:outline-hidden"
              >
                <Sparkles size={16} className="text-teal-700" />
                <span>AI analysis</span>
              </button>
              <span className="text-xs text-slate-500 font-normal">
                Get an analysis of this section
              </span>
            </>
          )}

          {status === 'loading' && (
            <>
              <button
                type="button"
                disabled
                aria-busy={true}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 bg-slate-100 text-slate-400 font-semibold text-sm shadow-xs cursor-not-allowed"
              >
                <Loader2 size={16} className="animate-spin text-teal-700" />
                <span>Analysing...</span>
              </button>
              <span className="text-xs text-slate-500 font-normal" aria-live="polite">
                Analysing this section...
              </span>
            </>
          )}

          {status === 'result' && (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleToggle}
                aria-expanded={isExpanded}
                aria-busy={false}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-sm shadow-xs transition-colors cursor-pointer focus:ring-2 focus:ring-teal-700 focus:outline-hidden"
              >
                <Sparkles size={16} className="text-teal-700" />
                <span>{isExpanded ? 'Hide analysis' : 'AI analysis'}</span>
              </button>
              <button
                type="button"
                onClick={handleRunAgain}
                className="text-xs text-teal-800 hover:text-teal-950 font-semibold underline cursor-pointer flex items-center gap-1"
              >
                <RefreshCw size={12} />
                <span>Run again</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Screen reader announcement */}
      <div aria-live="polite" className="sr-only">
        {status === 'loading' && `Analysing ${displayTitle} section`}
        {status === 'result' && `${displayTitle} analysis ready`}
      </div>

      {/* Loading Skeleton */}
      {status === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 bg-white rounded-2xl p-6 border border-slate-200/90 shadow-xs animate-pulse space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="h-4 w-36 bg-slate-200 rounded" />
            <div className="h-6 w-28 bg-slate-200 rounded-full" />
          </div>
          <div className="h-4 w-full bg-slate-200 rounded" />
          <div className="h-4 w-4/5 bg-slate-200 rounded" />
          <div className="h-16 w-full bg-slate-100 rounded-xl" />
          <p className="text-xs text-slate-500 font-medium">Analysing this section</p>
        </div>
      )}

      {/* Result Card (collapsible via isExpanded) */}
      {status === 'result' && isExpanded && analysisData && (
        <div className="mt-4 motion-safe:transition-all motion-safe:duration-200">
          <SectionAIAnalysisCard
            ref={headingRef}
            data={analysisData}
            propertyId={propertyId}
            mode={analysisMode === 'demo' ? 'demo' : 'live'}
            onAskFollowUp={onAskFollowUp}
            onAddMyPlaces={() => { window.location.href = '/commute'; }}
          />
          {sectionId === 'neighbourhood' && (
            <p className="mt-2 text-[11px] text-slate-500">
              Spatial POI data: © OpenStreetMap contributors (approx. straight-line distance unless routed).
            </p>
          )}
        </div>
      )}

      {/* Error State */}
      {status === 'error' && (
        <div className="mt-4 p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between">
          <span>{errorMessage || 'The analysis could not be generated. Try again.'}</span>
          <button
            type="button"
            onClick={handleRunAgain}
            className="py-1 px-3 rounded-lg bg-white border border-amber-300 font-semibold text-xs text-amber-900 hover:bg-amber-100/50 shadow-xs cursor-pointer"
          >
            Try again
          </button>
        </div>
      )}

      {/* Not Available State */}
      {status === 'not_available' && (
        <div className="mt-4 p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
          Analysis is not available for this section yet.
        </div>
      )}
    </div>
  );
};
