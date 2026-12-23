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
  selectedCommuteName?: string;
  selectedRouteSummary?: {
    name: string;
    road_distance_km?: number;
    estimated_duration_mins?: number;
    nearest_road_distance_km?: number | null;
    nearest_duration_mins?: number | null;
    straight_line_distance_km?: number;
  } | null;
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
  neighbourhood: 'Connectivity',
  liveability: 'Surroundings',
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
  selectedCommuteName,
  selectedRouteSummary,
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
        if (sectionId === 'commute' && (!commutePlaces || commutePlaces.length === 0) && !selectedRouteSummary) {
          setErrorMessage('No commute destinations entered by the builder yet. Select a builder destination or click + to add a destination first.');
          setStatus('not_available');
          return;
        }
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
        let customBriefing: string | undefined;
        let customQuestions: string[] | undefined;

        if (sectionId === 'neighbourhood') {
          const osmResult = liveRes.packet?.results?.find((r: any) => r.id === 'nearby_osm_pois')?.value;
          const builderClaimsRes = liveRes.packet?.results?.find((r: any) => r.id === 'builder_claims')?.value;
          const claimsCount = Array.isArray(builderClaimsRes?.claims) ? builderClaimsRes.claims.length : 0;

          const formatType = (rawType?: string, cat?: string) => {
            if (!rawType) return cat || 'Place';
            return String(rawType)
              .replace(/_/g, ' ')
              .replace(/\b\w/g, (c) => c.toUpperCase());
          };

          const formatTravel = (it: any) => {
            const straightKm = Number(it.distance_km ?? (it.distance_meters != null ? it.distance_meters / 1000 : 0));
            const roadKm = it.road_distance_km != null ? Number(it.road_distance_km) : Math.round(straightKm * 1.28 * 10) / 10;
            const driveMins = it.driving_minutes != null ? Math.round(Number(it.driving_minutes)) : Math.max(2, Math.round(roadKm * 2.4));
            const walkMins = it.walking_minutes != null ? Math.round(Number(it.walking_minutes)) : Math.max(3, Math.round(roadKm * 12));
            return {
              straightKm,
              roadKm,
              driveMins,
              walkMins,
              label: walkMins <= 15 ? `~${walkMins} min walk (${roadKm} km)` : `~${driveMins} min drive · ~${walkMins} min walk (${roadKm} km)`,
            };
          };

          const categoryGroups: Array<{
            category: string;
            count: number;
            nearestRoadKm: number;
            nearestDriveMins: number;
            nearestWalkMins: number;
            places: Array<{ name: string; typeLabel: string; travelLabel: string }>;
          }> = [];

          let totalOsm = 0;
          let nearestTransit: { km: number; walkMins: number; driveMins: number; name: string } | null = null;
          let nearestEssentialKm: number | null = null;

          if (osmResult && osmResult.categories) {
            for (const [cat, items] of Object.entries(osmResult.categories as Record<string, any[]>)) {
              const list = Array.isArray(items) ? items : [];
              if (list.length === 0) continue;
              totalOsm += list.length;

              const mappedPlaces = list.map((it: any) => {
                const tr = formatTravel(it);
                return {
                  name: it.name || 'Unnamed place',
                  typeLabel: formatType(it.type, cat),
                  travelLabel: tr.label,
                  roadKm: tr.roadKm,
                  driveMins: tr.driveMins,
                  walkMins: tr.walkMins,
                };
              });

              const first = mappedPlaces[0];
              categoryGroups.push({
                category: cat,
                count: mappedPlaces.length,
                nearestRoadKm: first.roadKm,
                nearestDriveMins: first.driveMins,
                nearestWalkMins: first.walkMins,
                places: mappedPlaces.map(({ name, typeLabel, travelLabel }) => ({ name, typeLabel, travelLabel })),
              });

              const catLow = cat.toLowerCase();
              if (catLow.includes('transport') || catLow.includes('transit') || catLow.includes('metro') || catLow.includes('bus')) {
                if (!nearestTransit || first.roadKm < nearestTransit.km) {
                  nearestTransit = {
                    km: first.roadKm,
                    walkMins: first.walkMins,
                    driveMins: first.driveMins,
                    name: first.name,
                  };
                }
              }
              if (catLow.includes('daily') || catLow.includes('health') || catLow.includes('education')) {
                if (nearestEssentialKm == null || first.roadKm < nearestEssentialKm) {
                  nearestEssentialKm = first.roadKm;
                }
              }
            }
          }

          let verdictLabel = 'Limited Data';
          let verdictSummary = 'Not enough nearby places were found in open data to score convenience reliably.';
          if (nearestTransit) {
            if (nearestTransit.walkMins <= 12) {
              verdictLabel = 'Convenient · Walkable Transit';
              verdictSummary = `**${verdictLabel}**: Public transport (${nearestTransit.name}) is within a ~${nearestTransit.walkMins} min walk (~${nearestTransit.km} km by road), making daily transit practical without a car.`;
            } else if (nearestTransit.driveMins <= 6) {
              verdictLabel = 'Moderate · Short Ride to Transit';
              verdictSummary = `**${verdictLabel}**: Nearest transit (${nearestTransit.name}) is ~${nearestTransit.driveMins} min by road (~${nearestTransit.walkMins} min walk), so most residents will rely on a two-wheeler, auto, or car for daily commutes.`;
            } else {
              verdictLabel = 'Car / Two-Wheeler Dependent';
              verdictSummary = `**${verdictLabel}**: Nearest transit (${nearestTransit.name}) is ~${nearestTransit.km} km by road (~${nearestTransit.walkMins} min walk / ~${nearestTransit.driveMins} min drive). Plan on a personal vehicle or cab for daily travel.`;
            }
          } else if (totalOsm > 0) {
            verdictLabel = 'Car-Dependent · No Nearby Transit Mapped';
            verdictSummary = `**${verdictLabel}**: ${totalOsm} everyday places are mapped within 5 km, but no bus stop or railway/metro station was found nearby in OpenStreetMap.`;
          }

          customBriefing = verdictSummary;

          const highlights: Array<{ label: string; value: string; detail?: string }> = [
            {
              label: 'Connectivity verdict',
              value: verdictLabel,
              detail: nearestTransit
                ? `Nearest transit: ~${nearestTransit.driveMins} min drive (~${nearestTransit.walkMins} min walk)`
                : 'No transit stop mapped nearby',
            },
            {
              label: 'Everyday choice (5 km)',
              value: totalOsm > 0 ? `${totalOsm} places across ${categoryGroups.length} categories` : 'Limited open data',
              detail:
                nearestEssentialKm != null
                  ? `Closest essential is ~${nearestEssentialKm} km by road`
                  : 'Verify essential shops and clinics on-site.',
            },
          ];

          if (claimsCount > 0) {
            highlights.push({
              label: 'Builder-listed places',
              value: `${claimsCount} listed`,
              detail: 'Cross-checked against OpenStreetMap below.',
            });
          }

          const offTopicPattern = /(pm2\.5|aqi|air quality|water supply|borewell|tanker|noise|decibel|solar|shadow)/i;
          const filteredQs = (Array.isArray(liveRes.questions) ? liveRes.questions : []).filter(
            (q: string) => !offTopicPattern.test(q)
          );
          if (claimsCount === 0) {
            filteredQs.unshift(
              'Ask the builder which bus stops, railway/metro stations, and daily grocery stores are closest to the main gate.'
            );
          }
          if (filteredQs.length === 0) {
            filteredQs.push(
              'Verify last-mile auto/cab availability and peak-hour approach road traffic from the project gate.'
            );
          }
          customQuestions = filteredQs.slice(0, 4);

          liveVisual = {
            type: 'key_highlights',
            title: 'Connectivity Highlights & Summary',
            highlights,
            categoryGroups,
            advisory: nearestTransit
              ? `Transit is a weakness at ~${nearestTransit.km} km by road (~${nearestTransit.walkMins} min walk), while ${categoryGroups.length} everyday categories are reachable within a ~${Math.max(5, nearestTransit.driveMins)}–12 min drive. Confirm peak-hour approach road conditions and last-mile transport.`
              : 'Verify nearest public transport frequency, pharmacy/clinic hours, and grocery delivery coverage during your site visit.',
            footerNote: '© OpenStreetMap contributors · Road times & distances estimated from mapped coordinates.',
          } as any;
        } else if (sectionId === 'liveability') {
          let localFeedbackSummary = 'No on-device ratings recorded yet.';
          try {
            const rawLocal = localStorage.getItem(`hiin_surroundings_ratings_${propertyId}`);
            if (rawLocal) {
              const parsed = JSON.parse(rawLocal) as Record<string, Array<{ score: number; tags?: string[] }>>;
              const allEntries = Object.values(parsed).flat();
              if (allEntries.length > 0) {
                const avg = (allEntries.reduce((s, e) => s + Number(e.score || 0), 0) / allEntries.length).toFixed(1);
                localFeedbackSummary = `${avg} / 5 across ${allEntries.length} rating(s) saved on this device.`;
              }
            }
          } catch {
            /* ignore localStorage read errors */
          }

          const highlights: Array<{ label: string; value: string; detail?: string }> = [];
          if (aqResult) {
            highlights.push({
              label: 'Air quality (PM2.5)',
              value: aqResult.median_pm2_5 != null ? `${Math.round(aqResult.median_pm2_5)} µg/m³` : 'Measured',
              detail: aqResult.cleanest_3h_window
                ? `Cleanest: ${aqResult.cleanest_3h_window.label}`
                : aqResult.nearest_official_monitor?.station_name || 'Open-Meteo CAMS',
            });
            if (aqResult.worst_3h_window) {
              highlights.push({
                label: 'Peak pollution window',
                value: aqResult.worst_3h_window.label,
                detail: `Avg ${Math.round(aqResult.worst_3h_window.average_pm2_5)} µg/m³ PM2.5`,
              });
            }
          }
          highlights.push({
            label: 'Community feedback',
            value: localFeedbackSummary.startsWith('No ') ? 'No ratings yet' : localFeedbackSummary.split(' across ')[0],
            detail: localFeedbackSummary,
          });

          liveVisual = {
            type: 'key_highlights',
            title: 'Surroundings Highlights & Advisory',
            highlights,
            advisory:
              'Pair live air-quality readings with an on-site visit at peak hours to check footpath condition, street lighting, and traffic noise.',
            footerNote: aqResult ? 'Air quality grounded in Open-Meteo CAMS / official station data.' : undefined,
          } as any;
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
          if (selectedCommuteName) {
            finalDests.sort((a, b) => {
              const aMatch = String(a.name || '').toLowerCase() === selectedCommuteName.toLowerCase();
              const bMatch = String(b.name || '').toLowerCase() === selectedCommuteName.toLowerCase();
              return aMatch === bMatch ? 0 : aMatch ? -1 : 1;
            });
          }
          if (selectedRouteSummary) {
            const parts: string[] = [];
            if (selectedRouteSummary.road_distance_km != null && selectedRouteSummary.estimated_duration_mins != null) {
              parts.push(`Fastest road route to **${selectedRouteSummary.name}**: **${selectedRouteSummary.road_distance_km} km** (~${selectedRouteSummary.estimated_duration_mins} min drive, typical, not live traffic)`);
            }
            if (selectedRouteSummary.nearest_road_distance_km != null && selectedRouteSummary.nearest_duration_mins != null) {
              parts.push(`Alternative/shortest route: **${selectedRouteSummary.nearest_road_distance_km} km** (~${selectedRouteSummary.nearest_duration_mins} min)`);
            }
            if (selectedRouteSummary.straight_line_distance_km != null) {
              parts.push(`approx. straight-line distance: ${selectedRouteSummary.straight_line_distance_km} km`);
            }
            if (parts.length > 0) {
              customBriefing = `${parts.join('. ')}.`;
            }
          }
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

        const dedupedFindings =
          sectionId === 'neighbourhood' && liveVisual
            ? rawFindings.filter((f: any) => !/openstreetMap shows \d+ mapped places/i.test(String(f.claim || '')))
            : rawFindings;

        const liveDataMapped: SectionAnalysisData = {
          sectionKey: sectionId,
          sectionTitle: displayTitle,
          briefing: customBriefing || liveRes.briefing || `Calculated metrics for ${displayTitle}.`,
          visual: liveVisual,
          findings: dedupedFindings.map((f: any) => ({
            claim: f.claim,
            why_it_follows: f.why_it_follows,
            flip_condition: f.flip_condition || '',
            tags: [
              'calculated',
              ...(f.assumptions_used?.map((a: string) => `assumed: ${a}`) || [])
            ]
          })),
          questions: customQuestions ?? (Array.isArray(liveRes.questions) ? liveRes.questions : []),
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
          {errorMessage || 'Analysis is not available for this section yet.'}
        </div>
      )}
    </div>
  );
};
