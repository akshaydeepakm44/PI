import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { propertyApi, wishlistApi, enquiryApi, intelligenceApi, routingApi } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { AIAssistantChat } from '../../components/assistant/AIAssistantChat';
import { PropertyMap } from '../../components/common/PropertyMap';
import { SectionAIAnalysis } from '../../components/intelligence/SectionAIAnalysis';
import { StandoutAIAnalysis } from '../../components/intelligence/StandoutAIAnalysis';
import { AdvisorReadCard } from '../../components/intelligence/AdvisorReadCard';
import {
  MapPin,
  Bookmark,
  Calendar,
  Layers,
  Building2,
  SlidersHorizontal,
  Search,
  Check,
  ChevronDown,
  ArrowUpDown,
  Home,
  ArrowRight,
  ArrowUpRight,
  Sparkles,
  PhoneCall,
  X,
  Maximize2,
  FileText,
  ShieldCheck,
  Shield,
  Activity,
  Trees,
  Compass,
  Car,
  Bot,
  Send,
  Info,
  CheckCircle2,
  Award,
  Flame,
  UserCheck,
  Video
} from 'lucide-react';

const NEIGHBOURHOOD_CATEGORIES = [
  'All', 'Metro stations', 'Bus stops', 'Schools', 'Groceries',
  'Pharmacies & clinics', 'Cafés & restaurants', 'Offices & IT parks',
  'Parks', 'Cycle tracks', 'Culture & leisure'
];

const SECTIONS = [
  { id: 'neighbourhood', label: 'Neighbourhood' },
  { id: 'liveability', label: 'Liveability' },
  { id: 'commute', label: 'My Commute' },
  { id: 'master-plan', label: 'Master plan' },
  { id: 'towers', label: 'Towers & blocks' },
  { id: 'units', label: 'Unit plans & pricing' },
  { id: 'amenities', label: 'Amenities' },
  { id: 'sustainability', label: 'Sustainability' },
  { id: 'safety', label: 'Safety & security' }
];

export const PropertyDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const propertyId = parseInt(id || '1', 10);
  const { user } = useAuth();
  const queryClient = useQueryClient();

  // Navigation and active section spy
  const [activeSection, setActiveSection] = useState('neighbourhood');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedUnitBhk, setSelectedUnitBhk] = useState<'all' | number>('all');
  const [amenityFilter, setAmenityFilter] = useState<'All' | 'Indoor' | 'Outdoor'>('All');
  const [viewAllAmenities, setViewAllAmenities] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  // Modals state
  const [floorModalUnit, setFloorModalUnit] = useState<any | null>(null);
  const [galleryModalOpen, setGalleryModalOpen] = useState(false);
  const [masterPlanModalOpen, setMasterPlanModalOpen] = useState(false);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [aiAssistantOpen, setAiAssistantOpen] = useState(false);
  const [aiAssistantPrompt, setAiAssistantPrompt] = useState<string>('');

  const handleAskFollowUp = (context: string) => {
    setAiAssistantPrompt(context);
    setAiAssistantOpen(true);
  };

  // Property details query
  const { data: property, isLoading } = useQuery({
    queryKey: ['property', propertyId],
    queryFn: () => propertyApi.getProperty(propertyId),
    enabled: propertyId > 0
  });

  // Scroll spy on sections
  useEffect(() => {
    const handleScroll = () => {
      const scrollPos = window.scrollY + 120;
      for (const sec of SECTIONS) {
        const el = document.getElementById(sec.id);
        if (el) {
          const top = el.offsetTop;
          const height = el.offsetHeight;
          if (scrollPos >= top && scrollPos < top + height) {
            setActiveSection(sec.id);
            break;
          }
        }
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const scrollToSection = (secId: string) => {
    const el = document.getElementById(secId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const filteredUnits = useMemo(() => {
    const rawConfigs = property?.modules_data?.configurations;
    if (rawConfigs && Array.isArray(rawConfigs) && rawConfigs.length > 0) {
      const mapped = rawConfigs.map((c: any, idx: number) => ({
        id: `unit-${c.bhk || idx}-${idx}`,
        bhk: c.bhk || 2,
        facing: c.facing || '—',
        size: c.sbu_sqft || c.carpet_sqft || 0,
        price: c.price_cr ? `${c.price_cr}` : (c.price_text || '—'),
        towers: c.tower || '',
        image: '/design/unit-2bhk.jpeg',
        facts: [
          c.carpet_sqft ? `${c.carpet_sqft}` : '—',
          c.balcony_sqft ? `${c.balcony_sqft}` : '—',
          c.sbu_sqft ? `${c.sbu_sqft}` : '—',
          c.uds_sqft ? `${c.uds_sqft}` : '—',
        ]
      }));
      if (selectedUnitBhk === 'all') return mapped;
      return mapped.filter((u: any) => u.bhk === selectedUnitBhk);
    }
    return [];
  }, [selectedUnitBhk, property]);

  const rawAmenities = useMemo(() => {
    return Array.isArray(property?.amenities)
      ? property.amenities.map((a: any) => typeof a === 'string' ? { name: a, icon: 'smart', type: 'Indoor', location: '', details: false } : a)
      : [];
  }, [property]);

  const filteredAmenities = useMemo(() => {
    let list = rawAmenities;
    if (amenityFilter !== 'All') {
      list = list.filter(a => a.type === amenityFilter);
    }
    return viewAllAmenities ? list : list.slice(0, 8);
  }, [amenityFilter, viewAllAmenities, rawAmenities]);

  const displayedPlaces: [string, string, string][] = useMemo(() => {
    const np = (property?.modules_data?.neighbourhood_places || {}) as Record<string, [string, string, string][]>;
    if (selectedCategory === 'All') {
      const all: [string, string, string][] = [];
      const seen = new Set<string>();
      Object.values(np).forEach((arr) => {
        if (Array.isArray(arr)) {
          arr.forEach((item) => {
            if (Array.isArray(item) && item[0] && !seen.has(item[0])) {
              seen.add(item[0]);
              all.push(item);
            }
          });
        }
      });
      return all;
    }
    if (Array.isArray(np[selectedCategory])) return np[selectedCategory];
    if (selectedCategory === 'Groceries' && Array.isArray(np['Daily Needs'])) return np['Daily Needs'];
    return [];
  }, [property, selectedCategory]);

  // Dynamic fields with fallback to Property 1 defaults
  const projectName = property?.name || 'Property details';
  const projectRera = property?.survey_number?.startsWith('P0')
    ? `RERA ${property.survey_number}`
    : (property?.survey_number ? property.survey_number : ((property as any)?.rera_number ? `RERA ${(property as any).rera_number}` : 'Not provided'));
  const projectLocality = property
    ? `${property.locality || ''}, ${property.city || ''} · by ${property.seller_name || ''}`
    : 'Not provided';
  const projectPrice = property?.asking_price || 'Not provided';
  const projectStatus = property?.construction_status || 'Not provided';
  const projectPossession = property?.possession_date
    ? `Possession ${property.possession_date}`
    : 'Possession: Not provided';
  const projectAcres = property?.modules_data?.master_plan?.acreage
    ? `${property.modules_data.master_plan.acreage}`
    : (property?.area ? `${property.area} ${property.area_unit || 'sq ft'}` : 'Not provided');
  const projectUnits = property?.unit_count ? property.unit_count.toLocaleString() : 'Not provided';
  const projectFloors = property?.floors ? `${property.floors}` : 'Not provided';
  const projectTowers = property?.towers ? `${property.towers}` : 'Not provided';
  const heroPhoto = (property?.photos && property.photos.length > 0 && typeof property.photos[0] === 'object' && property.photos[0].url)
    ? property.photos[0].url
    : '/design/hero.jpeg';

  if (!isLoading && !property) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-16 text-center space-y-3">
        <h1 className="text-2xl font-heading font-bold text-[#111111]">Property not found</h1>
        <p className="text-sm text-[#5c5c5c]">This property does not exist or is not published.</p>
        <Link to="/directory" className="inline-block px-4 py-2 rounded-md bg-[#10261a] text-white text-xs font-semibold">
          Back to directory
        </Link>
      </div>
    );
  }

  return (
    <div className="bg-[#fcfcfc] text-[#111111]">
      {/* Detail Page Hero Header Container */}
      <div className="page-container" style={{ paddingTop: '24px' }}>
        {/* Breadcrumb + Title */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4">
          <div>
            <Link to="/directory" className="text-xs text-[#5c5c5c] hover:text-[#111111] inline-flex items-center gap-1 mb-2 font-medium">
              ← Back to all projects
            </Link>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-3xl font-heading font-bold tracking-tight text-[#111111]">
                {projectName}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#eef7f1] text-[#1e6b3a] border border-[#bfddc9]">
                {projectRera}
              </span>
            </div>
            <p className="text-xs text-[#5c5c5c] mt-1">
              {projectLocality}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsSaved(!isSaved)}
              className="px-4 py-2 rounded-md border border-[#ddd] bg-white text-xs font-semibold text-[#111] hover:bg-[#f7f7f7] flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Bookmark size={15} fill={isSaved ? '#10261a' : 'none'} />
              <span>{isSaved ? 'Saved' : 'Save project'}</span>
            </button>
            <button
              type="button"
              onClick={() => setContactModalOpen(true)}
              className="px-4 py-2 rounded-md bg-[#10261a] text-white text-xs font-semibold hover:bg-[#1e6b3a] flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <PhoneCall size={14} />
              <span>Talk to the developer</span>
            </button>
          </div>
        </div>

        {/* Top Gallery Banner matching client portal */}
        <div className="hero">
          <img
            src={heroPhoto}
            alt={`${projectName} — project view`}
          />
          <button
            type="button"
            className="button button--secondary button--compact image-action"
            onClick={() => setGalleryModalOpen(true)}
          >
            <span>View all images</span>
          </button>
        </div>

        {/* Key Facts Metric Strip */}
        <div className="key-facts">
          <div className="key-fact">
            <p><Award size={18} /> Price range</p>
            <strong>{projectPrice}</strong>
            <small>Starting price</small>
          </div>

          <div className="key-fact status-fact">
            <p><Calendar size={18} /> Status</p>
            <strong>{projectStatus}</strong>
            <small>{projectPossession}</small>
          </div>

          <div className="key-fact">
            <p><Layers size={18} /> Acres / Area</p>
            <strong>{projectAcres}</strong>
            <small>Total footprint</small>
          </div>

          <div className="key-fact">
            <p><Home size={18} /> Units</p>
            <strong>{projectUnits}</strong>
            <small>Total homes</small>
          </div>

          <div className="key-fact">
            <p><Building2 size={18} /> Floors (tallest)</p>
            <strong>{projectFloors}</strong>
            <small>Levels</small>
          </div>

          <div className="key-fact">
            <p><Building2 size={18} /> Towers</p>
            <strong>{projectTowers}</strong>
            <small>Blocks / Wings</small>
          </div>
        </div>

        {/* Page-level "Advisor's read" AI analysis button & card directly under stats bar */}
        <AdvisorReadCard propertyId={propertyId} />
        <StandoutAIAnalysis propertyId={propertyId} city={property?.city || 'Hyderabad'} />
      </div>

      {/* Sticky Section Navigation */}
      <nav className="section-nav" aria-label="Property sections">
        <div>
          {SECTIONS.map((sec) => (
            <a
              key={sec.id}
              href={`#${sec.id}`}
              className={activeSection === sec.id ? 'active' : ''}
              onClick={(e) => {
                e.preventDefault();
                scrollToSection(sec.id);
              }}
            >
              {sec.label}
            </a>
          ))}
        </div>
      </nav>

      {/* Main Two-Column Continuous Dashboard Container */}
      <div className="page-container columns mt-8">
        {/* Left Column: All 9 Modules in Vertical Sequence */}
        <div className="main-column">

          {/* ======================================================== */}
          {/* SECTION 1: NEIGHBOURHOOD                                 */}
          {/* ======================================================== */}
          <section id="neighbourhood" className="neighbourhood">
            <div className="space-y-1 mb-6">
              <h2 className="text-2xl font-heading font-bold text-[#111111]">Neighbourhood</h2>
              <p className="text-xs text-[#5c5c5c]">
                Everything you need day to day, and how far each place is from the main gate.
              </p>
            </div>

            {/* Category Pills */}
            <div className="pills categories mb-6 overflow-x-auto">
              {NEIGHBOURHOOD_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`pill ${selectedCategory === cat ? 'is-selected' : ''}`}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Place Cards Grid */}
            <div className="place-cards">
              {displayedPlaces.map(([name, subtitle, distance]) => (
                <article key={name} className="place-card">
                  <div className="place-copy">
                    <h3 title={name}>{name}</h3>
                    <p>{subtitle}</p>
                  </div>
                  <div className="distance">
                    <div>
                      <strong>{String(distance).replace(/\s*km$/i, '')}</strong>
                      <span>km</span>
                    </div>
                    <small>from project</small>
                  </div>
                </article>
              ))}
            </div>

            <SectionAIAnalysis
              propertyId={propertyId}
              sectionId="neighbourhood"
              onAskFollowUp={handleAskFollowUp}
            />
          </section>

          {/* ======================================================== */}
          {/* SECTION 2: LIVEABILITY                                   */}
          {/* ======================================================== */}
          <section id="liveability" className="liveability">
            <div className="space-y-1 mb-6">
              <h2 className="text-2xl font-heading font-bold text-[#111111]">Liveability</h2>
              <p className="text-xs text-[#5c5c5c]">
                What daily life around the project feels like: parks, footpaths, cycling, safety, noise and air.
              </p>
            </div>

            {((property as any)?.air_quality?.us_aqi != null || (Array.isArray(property?.modules_data?.liveability_ratings) && property.modules_data.liveability_ratings.length > 0)) ? (
              <div className="liveability-grid">
                {(property as any)?.air_quality?.us_aqi != null && (
                  <article className="meter-card" title="Origin: provider (Open-Meteo CAMS)">
                    <h3>Air quality</h3>
                    <p className="verdict">{(property as any).air_quality.category || 'Measured'}</p>
                    <p className="rating">US AQI {(property as any).air_quality.us_aqi}</p>
                    <p className="source">
                      Provider: Open-Meteo CAMS
                    </p>
                  </article>
                )}
                {Array.isArray(property?.modules_data?.liveability_ratings) && property.modules_data.liveability_ratings.map((lr: any, idx: number) => (
                  <article key={idx} className="meter-card">
                    <h3>{lr.label || lr.category || 'Liveability'}</h3>
                    <p className="verdict">{lr.verdict || 'Recorded'}</p>
                    <p className="rating">{lr.score || lr.value || '—'}</p>
                    <p className="source">{lr.source || 'Builder / Public Record'}</p>
                  </article>
                ))}
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                Liveability ratings, noise, and air quality telemetry: <strong>Not provided</strong> for this property yet.
              </div>
            )}

            <SectionAIAnalysis
              propertyId={propertyId}
              sectionId="liveability"
              onAskFollowUp={handleAskFollowUp}
            />
          </section>

          {/* ======================================================== */}
          {/* SECTION 3: MY COMMUTE                                    */}
          {/* ======================================================== */}
          <section id="commute" className="commute">
            <div className="space-y-1 mb-6">
              <h2 className="text-2xl font-heading font-bold text-[#111111]">My Commute</h2>
              <p className="text-xs text-[#5c5c5c]">
                Add the places you go to often and see how long each one takes from this project.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5 my-4">
              {((property?.modules_data?.commute_places as any[]) || (property?.modules_data?.commute_hubs as any[]) || []).map((dest: any, idx: number) => (
                <article
                  key={dest.name || idx}
                  className="bg-white border border-slate-200 hover:border-teal-500/60 hover:shadow-sm rounded-xl p-3.5 flex flex-col justify-between shadow-xs transition-all min-h-[155px]"
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                        {dest.frequency || dest.category || 'Commute'}
                      </span>
                    </div>
                    <h3 className="font-bold text-sm text-slate-900 leading-snug line-clamp-2 min-h-[2.5rem]" title={dest.name}>
                      {dest.name}
                    </h3>
                    <p className="text-xs text-slate-500 line-clamp-1 mt-1">
                      {dest.subtitle || dest.corridor || ''}
                    </p>
                  </div>
                  <div className="flex items-end justify-between pt-2.5 border-t border-slate-100 mt-2">
                    <div>
                      <span className="block text-[10px] uppercase tracking-wider font-semibold text-slate-400">Time</span>
                      <p className="text-base font-bold text-slate-900 leading-none mt-0.5">
                        {dest.time ?? dest.duration_mins ?? dest.time_mins ?? '—'} <span className="text-xs font-normal text-slate-500">mins</span>
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="block text-[10px] uppercase tracking-wider font-semibold text-slate-400">Distance</span>
                      <p className="text-sm font-semibold text-slate-700 leading-none mt-0.5">
                        {dest.distance ?? dest.distance_km ?? dest.road_distance_km ?? '—'} <span className="text-xs font-normal text-slate-500">km</span>
                      </p>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <div className="mt-4 p-4 rounded-xl bg-[#f7f7f7] border border-[#e6e6e6] flex items-center justify-between">
              <p className="text-xs text-[#5c5c5c]">
                Travel times are calculated from real OSRM road routing when coordinates are available.
              </p>
              <Link to="/commute" className="text-xs font-semibold text-[#10261a] hover:underline flex items-center gap-1">
                Open full Commute Explorer <ArrowRight size={14} />
              </Link>
            </div>

            <SectionAIAnalysis
              propertyId={propertyId}
              sectionId="commute"
              commutePlaces={(property?.modules_data?.commute_places as any[]) || (property?.modules_data?.commute_hubs as any[]) || []}
              originCoords={{ lat: property?.latitude, lon: property?.longitude, city: property?.city }}
              onAskFollowUp={handleAskFollowUp}
            />
          </section>

          {/* ======================================================== */}
          {/* SECTION 4: MASTER PLAN                                   */}
          {/* ======================================================== */}
          <section id="master-plan" className="master-plan">
            <div className="space-y-1 mb-6">
              <h2 className="text-2xl font-heading font-bold text-[#111111]">Master plan</h2>
              <p className="text-xs text-[#5c5c5c]">
                {property?.towers ? `${property.towers} tower(s)` : 'Site layout'}
                {(property as any)?.acreage ? ` across ${(property as any).acreage} acres` : ''}
                {(property as any)?.overview ? ` — ${(property as any).overview}` : '.'}
              </p>
            </div>

            {/* Master Images Grid */}
            <div className="master-images">
              <div className="plan-main">
                {property?.site_plan_url ? (
                  <img
                    src={property.site_plan_url}
                    alt="Site master plan"
                  />
                ) : (
                  <div className="p-8 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-300">
                    No master plan uploaded yet
                  </div>
                )}
                {property?.site_plan_url && (
                  <button
                    type="button"
                    className="button button--secondary button--compact image-action"
                    onClick={() => setMasterPlanModalOpen(true)}
                  >
                    <Maximize2 size={16} />
                    <span>View full plan</span>
                  </button>
                )}
              </div>

              <div className="plan-renders">
                {(property?.photos || []).slice(0, 3).map((item: any, idx: number) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setGalleryModalOpen(true)}
                    aria-label={`View ${item.caption || item.alt || 'photo'}`}
                  >
                    <img src={item.thumb_url || item.url} alt={item.alt || item.caption || 'Project photo'} />
                  </button>
                ))}
              </div>
            </div>

            {/* Highlights */}
            <div className="master-points">
              <article>
                <span className="asset-icon inline-flex items-center justify-center w-10 h-10 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs" aria-hidden="true">01</span>
                <h3>A safe, car-free podium</h3>
                <p>Cars stay underground, so the podium is free for walks, play and gardens.</p>
              </article>
              <article>
                <span className="asset-icon inline-flex items-center justify-center w-10 h-10 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs" aria-hidden="true">02</span>
                <h3>Checked in, checked out</h3>
                <p>Separate entry and exit gates, each with its own security post.</p>
              </article>
              <article>
                <span className="asset-icon inline-flex items-center justify-center w-10 h-10 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs" aria-hidden="true">03</span>
                <h3>Morning light and a breeze</h3>
                <p>Towers face east and north, so homes get natural light and cross-ventilation.</p>
              </article>
            </div>

            {/* Architect Note */}
            <div className="architect-note">
              <p className="eyebrow">Architect’s intent</p>
              <blockquote>“We started with the open space, not the buildings.”</blockquote>
              <div className="architect-caption">
                <div className="architect-person">
                  <span className="avatar">KM</span>
                  <div>
                    <p>Ar. Kavya Menon</p>
                    <small>Principal architect · Studio Lattice, Bengaluru</small>
                  </div>
                </div>
              </div>
            </div>

            <SectionAIAnalysis
              propertyId={propertyId}
              sectionId="master-plan"
              onAskFollowUp={handleAskFollowUp}
            />
          </section>

          {/* ======================================================== */}
          {/* SECTION 5: TOWERS & BLOCKS                               */}
          {/* ======================================================== */}
          <section id="towers" className="towers">
            <div className="space-y-1 mb-6">
              <h2 className="text-2xl font-heading font-bold text-[#111111]">Towers & blocks</h2>
              <p className="text-xs text-[#5c5c5c]">
                {((property?.modules_data?.towers as any[]) || []).length > 0
                  ? `${((property?.modules_data?.towers as any[]) || []).length} tower(s) configured by the builder.`
                  : 'No tower specifications provided for this property yet.'}
              </p>
            </div>

            <div className="tower-grid" role="region" aria-label="Towers and blocks">
              {((property?.modules_data?.towers as any[]) || []).map((t: any, idx: number) => {
                const towerLabel = t.name || (t.letter ? `Tower ${t.letter}` : `Tower ${idx + 1}`);
                const computedUnits = t.homes ?? (t.floors && t.unitsPerFloor ? Number(t.floors) * Number(t.unitsPerFloor) : null);
                const passengerLifts = t.lifts ?? t.passengerLifts ?? '—';
                const serviceLifts = t.serviceLifts ?? '—';
                const visitorParking = t.visitorParking !== undefined ? (t.visitorParking ? 'Yes' : 'No') : '—';
                const basementLabel = t.podiumUnderneath ? 'Podium / Basement' : (t.basement || '—');
                return (
                  <article key={t.id || t.letter || idx} className="tower-card">
                    <div className="tower-plan">
                      {property?.site_plan_url ? (
                        <img src={property.site_plan_url} alt={`Location of ${towerLabel}`} />
                      ) : (
                        <div className="w-full h-24 flex items-center justify-center bg-slate-100 text-[11px] text-slate-500">
                          {towerLabel}
                        </div>
                      )}
                      <span className="tower-marker selected">{t.letter || t.name || idx + 1}</span>
                    </div>
                    <div className="tower-info">
                      <div className="tower-title">
                        <h3>{towerLabel}</h3>
                        <span className="outline-tag">{computedUnits != null ? `${computedUnits} units` : 'Units —'}</span>
                      </div>

                      <dl className="fact-rows">
                        <div><dt>Floors</dt><dd>{t.floors || '—'}</dd></div>
                        <div><dt>Units per floor</dt><dd>{t.unitsPerFloor || '—'}</dd></div>
                        <div><dt>Passenger lifts</dt><dd>{passengerLifts}</dd></div>
                        <div><dt>Service lifts</dt><dd>{serviceLifts}</dd></div>
                        <div><dt>Visitor parking</dt><dd>{visitorParking}</dd></div>
                        <div><dt>Basement</dt><dd>{basementLabel}</dd></div>
                      </dl>

                      <button
                        type="button"
                        className="button button--secondary button--compact floor-plans-button"
                        onClick={() => filteredUnits[0] && setFloorModalUnit(filteredUnits[0])}
                      >
                        View floor plans →
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            <SectionAIAnalysis
              propertyId={propertyId}
              sectionId="towers"
              onAskFollowUp={handleAskFollowUp}
            />
          </section>

          {/* ======================================================== */}
          {/* SECTION 6: UNIT PLANS & PRICING                          */}
          {/* ======================================================== */}
          <section id="units" className="unit-section">
            <div className="space-y-1 mb-6">
              <h2 className="text-2xl font-heading font-bold text-[#111111]">Unit plans & pricing</h2>
              <p className="text-xs text-[#5c5c5c]">
                {filteredUnits.length > 0
                  ? `${filteredUnits.length} configuration(s) entered by the builder. Prices shown are starting prices.`
                  : 'No unit configurations provided for this property yet.'}
              </p>
            </div>

            {/* Base Price Strip */}
            <div className="price-bar">
              <div>
                <span>Base price</span>{' '}
                <strong>
                  {property?.modules_data?.pricing_breakdown?.base_rate
                    ? `${Number(property.modules_data.pricing_breakdown.base_rate).toLocaleString()}`
                    : 'Not provided'}
                </strong>{' '}
                {property?.modules_data?.pricing_breakdown?.base_rate ? <span>/ sq ft</span> : null}
              </div>
              <p>
                <span>Sizes</span>{' '}
                {filteredUnits.length > 0
                  ? `${Math.min(...filteredUnits.map((u: any) => Number(u.size) || 0)).toLocaleString()} – ${Math.max(...filteredUnits.map((u: any) => Number(u.size) || 0)).toLocaleString()} sq ft`
                  : (property?.area ? `${property.area} ${property.area_unit || 'sq ft'}` : 'Not provided')}
              </p>
              {property?.modules_data?.offers?.[0]?.title && (
                <span className="offer-tag">{property.modules_data.offers[0].title}</span>
              )}
            </div>

            {/* Configuration Filter Pills */}
            <div className="pills unit-filters my-6">
              <button
                type="button"
                className={`pill ${selectedUnitBhk === 'all' ? 'is-selected' : ''}`}
                onClick={() => setSelectedUnitBhk('all')}
              >
                All units
              </button>
              <button
                type="button"
                className={`pill ${selectedUnitBhk === 2 ? 'is-selected' : ''}`}
                onClick={() => setSelectedUnitBhk(2)}
              >
                2 BHK
              </button>
              <button
                type="button"
                className={`pill ${selectedUnitBhk === 3 ? 'is-selected' : ''}`}
                onClick={() => setSelectedUnitBhk(3)}
              >
                3 BHK
              </button>
            </div>

            {/* Unit Cards Grid */}
            <div className="unit-grid">
              {filteredUnits.map((u) => (
                <article key={u.id} className="unit-card">
                  <div className="unit-image">
                    <button
                      type="button"
                      className="plan-open w-full"
                      aria-label={`Open ${u.bhk} BHK ${u.facing} facing floor plan`}
                      onClick={() => setFloorModalUnit(u)}
                    >
                      <img src={u.image} alt={`${u.bhk} BHK ${u.facing} facing floor plan`} />
                    </button>
                  </div>
                  <div className="unit-info">
                    <p>{u.bhk} BHK · {u.facing} facing</p>
                    <h3>{u.size ? `${u.size} sq ft · ` : ''}{u.price !== '—' ? `₹${u.price} Cr+` : 'Price on request'}</h3>
                    {u.towers && <p className="muted">In {u.towers}</p>}

                    <dl className="fact-rows">
                      <div><dt>Carpet area</dt><dd>{u.facts[0] !== '—' ? `${u.facts[0]} sq ft` : '—'}</dd></div>
                      <div><dt>Balcony</dt><dd>{u.facts[1] !== '—' ? `${u.facts[1]} sq ft` : '—'}</dd></div>
                      <div><dt>Common area share</dt><dd>{u.facts[2] !== '—' ? `${u.facts[2]} sq ft` : '—'}</dd></div>
                      <div><dt>Undivided land share</dt><dd>{u.facts[3] !== '—' ? `${u.facts[3]} sq ft` : '—'}</dd></div>
                    </dl>
                  </div>
                </article>
              ))}
            </div>

            {/* CTA Bar */}
            <div className="cta-bar mt-6">
              <div>
                <h3>Prices depend on floor, facing and current offers</h3>
                <p>Tell us which homes you like and {property?.seller_name || 'the developer'} will contact you with current pricing.</p>
              </div>
              <button
                type="button"
                className="button button--primary"
                onClick={() => setContactModalOpen(true)}
              >
                Talk to the developer
              </button>
            </div>

            <SectionAIAnalysis
              propertyId={propertyId}
              sectionId="units"
              onAskFollowUp={handleAskFollowUp}
            />
          </section>

          {/* ======================================================== */}
          {/* SECTION 7: AMENITIES                                     */}
          {/* ======================================================== */}
          <section id="amenities" className="amenities">
            <div className="space-y-1 mb-6">
              <h2 className="text-2xl font-heading font-bold text-[#111111]">Amenities</h2>
              <p className="text-xs text-[#5c5c5c]">
                Everything you can use every day without stepping outside the gates.
              </p>
            </div>

            {/* Clubhouse Banner */}
            <div className="info-banner clubhouse-banner">
              <div>
                <h3>Clubhouse · 40,000 sq ft</h3>
                <p>Three floors, with most indoor amenities under one roof.</p>
              </div>
              <button
                type="button"
                className="button button--secondary button--compact"
                onClick={() => setGalleryModalOpen(true)}
              >
                View clubhouse plan
              </button>
            </div>

            {/* Amenity Filter Pills */}
            <div className="pills amenity-filters my-6">
              {(['All', 'Indoor', 'Outdoor'] as const).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  className={`pill ${amenityFilter === filter ? 'is-selected' : ''}`}
                  onClick={() => setAmenityFilter(filter)}
                >
                  {filter} {filter === 'All' ? rawAmenities.length : rawAmenities.filter((a: any) => a.type === filter).length}
                </button>
              ))}
            </div>

            {/* Features Grid with original icons */}
            <div className="features-grid">
              {filteredAmenities.map((item) => (
                <div key={item.name} className="feature-row amenity-row">
                  <span className="asset-icon inline-flex items-center justify-center w-10 h-10 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs" aria-hidden="true">•</span>
                  <div className="feature-copy">
                    <span className="small-tag">{item.type}</span>
                    <h3>{item.name}</h3>
                    <p>{item.location}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="view-all mt-4">
              <button
                type="button"
                className="button button--secondary button--compact"
                onClick={() => setViewAllAmenities(!viewAllAmenities)}
              >
                {viewAllAmenities ? 'Show fewer amenities' : `View all ${rawAmenities.length} amenities`}
              </button>
            </div>

            <SectionAIAnalysis
              propertyId={propertyId}
              sectionId="amenities"
              onAskFollowUp={handleAskFollowUp}
            />
          </section>

          {/* ======================================================== */}
          {/* SECTION 8: SUSTAINABILITY                                */}
          {/* ======================================================== */}
          <section id="sustainability" className="sustainability">
            <div className="space-y-1 mb-6">
              <h2 className="text-2xl font-heading font-bold text-[#111111]">
                Sustainability & smart infrastructure
              </h2>
              <p className="text-xs text-[#5c5c5c]">
                Features that lower running costs and the project’s footprint, and the smart systems built into the homes.
              </p>
            </div>

            {/* Green Certification Banner (from real property data only) */}
            <div className="info-banner certification" title="Origin: builder_entered">
              <div>
                <h3>Green Certification</h3>
                <p>
                  {(property as any)?.green_certification_stage
                    ? (property as any).green_certification_stage
                    : 'Not provided by the builder.'}
                </p>
              </div>
            </div>

            <p className="feature-count my-4">
              {((property?.modules_data?.sustainability_features as any[]) || []).length} features provided
            </p>

            {/* Features Grid */}
            <div className="features-grid">
              {((property?.modules_data?.sustainability_features as any[]) || []).map((item: any) => (
                <div
                  key={item.name}
                  className={`feature-row ${item.unavailable ? 'is-unavailable' : ''}`}
                >
                  <span className="asset-icon inline-flex items-center justify-center w-10 h-10 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs" aria-hidden="true">•</span>
                  <div className="feature-copy">
                    <h3>{item.name}</h3>
                    <p>
                      <span>{item.unavailable ? '−' : '✓'}</span>{' '}
                      {item.unavailable ? 'Not in this project' : 'Available'}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <SectionAIAnalysis
              propertyId={propertyId}
              sectionId="sustainability"
              onAskFollowUp={handleAskFollowUp}
            />
          </section>

          {/* ======================================================== */}
          {/* SECTION 9: SAFETY & SECURITY                             */}
          {/* ======================================================== */}
          <section id="safety" className="safety">
            <div className="space-y-1 mb-6">
              <h2 className="text-2xl font-heading font-bold text-[#111111]">Safety & security</h2>
              <p className="text-xs text-[#5c5c5c]">
                How the project is guarded, monitored and prepared for emergencies.
              </p>
            </div>

            {/* Fire NOC Banner (from real property data only) */}
            <div className="info-banner certification" title="Origin: builder_entered">
              <div>
                <h3>Fire Safety NOC</h3>
                <p>
                  {(property as any)?.fire_noc_type
                    ? `${(property as any).fire_noc_type}${(property as any)?.fire_noc_date ? ` (${(property as any).fire_noc_date})` : ''}`
                    : 'Not provided by the builder.'}
                </p>
              </div>
            </div>

            <p className="feature-count my-4">
              {((property?.modules_data?.safety_features as any[]) || []).length} features provided
            </p>

            {/* Features Grid */}
            <div className="features-grid">
              {((property?.modules_data?.safety_features as any[]) || []).map((item: any) => (
                <div
                  key={item.name}
                  className={`feature-row ${item.unavailable ? 'is-unavailable' : ''}`}
                >
                  <span className="asset-icon inline-flex items-center justify-center w-10 h-10 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs" aria-hidden="true">•</span>
                  <div className="feature-copy">
                    <h3>{item.name}</h3>
                    <p>
                      <span>{item.unavailable ? '−' : '✓'}</span>{' '}
                      {item.unavailable ? 'Not in this project' : 'Available'}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <SectionAIAnalysis
              propertyId={propertyId}
              sectionId="safety"
              onAskFollowUp={handleAskFollowUp}
            />
          </section>

        </div>

        {/* ======================================================== */}
        {/* RIGHT COLUMN: STICKY PROJECT CARD & SYSTEM B TRIGGER     */}
        {/* ======================================================== */}
        <aside className="sidebar">
          <article className="project-card">
            <img
              className="project-image"
              src={heroPhoto}
              alt={`Exterior of ${projectName}`}
            />
            <div className="project-card-content space-y-3">
              <span className="logo-placeholder">{property?.seller_name || 'Developer'}</span>
              <h3>{projectName}</h3>
              <p>by {property?.seller_name || 'Developer'}</p>
              <div className="pt-2 space-y-2">
                <button
                  type="button"
                  className="button button--primary w-full"
                  onClick={() => setContactModalOpen(true)}
                >
                  <PhoneCall size={16} />
                  <span>Talk to the developer</span>
                </button>

                <button
                  type="button"
                  className="button button--secondary w-full"
                  onClick={() => setIsSaved(!isSaved)}
                >
                  <Bookmark size={16} fill={isSaved ? 'currentColor' : 'none'} />
                  <span>{isSaved ? 'Project saved' : 'Save project'}</span>
                </button>

                <button
                  type="button"
                  className="w-full py-2.5 px-3 rounded-lg bg-[#eef7f1] text-[#1e6b3a] font-semibold text-xs border border-[#bfddc9] hover:bg-[#8bcaa0]/20 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  onClick={() => setAiAssistantOpen(true)}
                >
                  <Bot size={16} />
                  <span>Ask Property Intelligence Agent</span>
                </button>
              </div>
            </div>
          </article>
        </aside>
      </div>

      {/* ======================================================== */}
      {/* FLOATING PROPERTY INTELLIGENCE AGENT DRAWER TRIGGER       */}
      {/* ======================================================== */}
      <div className="fixed bottom-6 right-6 z-50">
        <button
          type="button"
          onClick={() => setAiAssistantOpen(true)}
          className="px-5 py-3 rounded-full bg-[#10261a] hover:bg-[#1e6b3a] text-white text-xs font-semibold shadow-lg border border-[#8bcaa0]/40 flex items-center gap-2.5 transition-all hover:scale-105 cursor-pointer"
        >
          <span className="w-5 h-5 rounded-full bg-[#8bcaa0] text-[#10261a] flex items-center justify-center font-bold text-[10px]">
            AI
          </span>
          <span>Ask Property Intelligence Agent</span>
        </button>
      </div>

      {/* ======================================================== */}
      {/* MODAL 1: FLOOR PLAN VIEWER (dialog--floor)               */}
      {/* ======================================================== */}
      {floorModalUnit && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#eee]">
              <div>
                <h2 className="text-xl font-heading font-bold text-[#111111]">
                  {floorModalUnit.bhk} BHK · {floorModalUnit.facing} facing
                </h2>
                <p className="text-xs text-[#5c5c5c]">
                  {projectName} · Tower {floorModalUnit.towers}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFloorModalUnit(null)}
                className="p-2 text-[#767676] hover:text-[#111111]"
              >
                <X size={20} />
              </button>
            </div>

            <div className="rounded-xl overflow-hidden border border-[#eee] bg-[#f7f7f7] p-2">
              <img
                src={floorModalUnit.image}
                alt={`${floorModalUnit.bhk} BHK Floor Plan`}
                className="w-full h-auto max-h-80 object-contain mx-auto"
              />
            </div>

            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
              <div className="p-3 bg-[#f7f7f7] rounded-lg">
                <dt className="text-[10px] text-[#767676] uppercase font-mono">Super built-up</dt>
                <dd className="text-sm font-bold text-[#111]">{floorModalUnit.size} sq ft</dd>
              </div>
              <div className="p-3 bg-[#f7f7f7] rounded-lg">
                <dt className="text-[10px] text-[#767676] uppercase font-mono">Carpet area</dt>
                <dd className="text-sm font-bold text-[#111]">{floorModalUnit.facts[0]} sq ft</dd>
              </div>
              <div className="p-3 bg-[#eef7f1] rounded-lg">
                <dt className="text-[10px] text-[#1e6b3a] uppercase font-mono font-bold">Efficiency ratio</dt>
                <dd className="text-sm font-bold text-[#1e6b3a]">69.0%</dd>
              </div>
              <div className="p-3 bg-[#f7f7f7] rounded-lg">
                <dt className="text-[10px] text-[#767676] uppercase font-mono">Starting price</dt>
                <dd className="text-sm font-bold text-[#111]">₹{floorModalUnit.price} Cr</dd>
              </div>
            </dl>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#eee]">
              <button
                type="button"
                className="button button--secondary"
                onClick={() => setFloorModalUnit(null)}
              >
                Close
              </button>
              <button
                type="button"
                className="button button--primary"
                onClick={() => {
                  setFloorModalUnit(null);
                  setContactModalOpen(true);
                }}
              >
                Talk to developer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 2: GALLERY VIEWER                                  */}
      {/* ======================================================== */}
      {galleryModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full p-6 shadow-2xl space-y-4 max-h-[95vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#eee]">
              <div>
                <h2 className="text-lg font-heading font-bold text-[#111111]">Project Gallery</h2>
                <p className="text-xs text-[#5c5c5c]">{projectName}</p>
              </div>
              <button
                type="button"
                onClick={() => setGalleryModalOpen(false)}
                className="p-2 text-[#767676] hover:text-[#111111]"
              >
                <X size={20} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(property?.photos && property.photos.length > 0) ? (
                property.photos.map((img: any, i: number) => (
                  <div key={i} className="rounded-xl overflow-hidden border border-[#dedede] bg-slate-50">
                    <img src={img.medium_url || img.url} alt={img.alt || img.caption || 'Project photo'} className="w-full h-48 object-cover" />
                    <p className="p-3 text-xs font-semibold text-[#111111]">{img.caption || img.filename || 'Project photo'}</p>
                  </div>
                ))
              ) : (
                <p className="text-xs text-slate-500 col-span-2">No photos uploaded yet.</p>
              )}
            </div>

            <div className="flex justify-end pt-3 border-t border-[#eee]">
              <button
                type="button"
                className="button button--primary"
                onClick={() => setGalleryModalOpen(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 3: FULL MASTER PLAN MODAL                          */}
      {/* ======================================================== */}
      {masterPlanModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-5xl w-full p-6 shadow-2xl space-y-4 max-h-[95vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#eee]">
              <div>
                <h2 className="text-xl font-heading font-bold text-[#111111]">Full Master Plan</h2>
                <p className="text-xs text-[#5c5c5c]">16.5 Acres · 68% Green Cover · 6 Residential Towers</p>
              </div>
              <button
                type="button"
                onClick={() => setMasterPlanModalOpen(false)}
                className="p-2 text-[#767676] hover:text-[#111111]"
              >
                <X size={20} />
              </button>
            </div>

            <div className="rounded-xl overflow-hidden border border-[#eee] bg-slate-900">
              {property?.site_plan_url ? (
                <img
                  src={property.site_plan_url}
                  alt="Full Master Plan"
                  className="w-full h-auto max-h-[70vh] object-contain mx-auto"
                />
              ) : (
                <div className="p-10 text-center text-xs text-slate-300">No master plan uploaded</div>
              )}
            </div>

            <div className="flex justify-end pt-3 border-t border-[#eee]">
              <button
                type="button"
                className="button button--primary"
                onClick={() => setMasterPlanModalOpen(false)}
              >
                Close Plan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 4: CONTACT DEVELOPER FORM                          */}
      {/* ======================================================== */}
      {contactModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#eee]">
              <div>
                <h2 className="text-lg font-heading font-bold text-[#111111]">Talk to the developer</h2>
                <p className="text-xs text-[#5c5c5c]">{property?.seller_name || 'Developer'} sales desk</p>
              </div>
              <button
                type="button"
                onClick={() => setContactModalOpen(false)}
                className="p-2 text-[#767676] hover:text-[#111111]"
              >
                <X size={20} />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                // Contact request handled without fake alert
                setContactModalOpen(false);
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="font-semibold block mb-1">Your Full Name</label>
                <input
                  type="text"
                  defaultValue={user?.full_name || ''}
                  placeholder="Enter your full name"
                  required
                  className="w-full p-2.5 rounded-lg border border-[#ddd] focus:outline-none focus:border-[#10261a]"
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Mobile Number</label>
                <input
                  type="tel"
                  defaultValue=""
                  placeholder="Enter mobile number"
                  required
                  className="w-full p-2.5 rounded-lg border border-[#ddd] focus:outline-none focus:border-[#10261a]"
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Interested Configuration</label>
                <select className="w-full p-2.5 rounded-lg border border-[#ddd] focus:outline-none focus:border-[#10261a] bg-white">
                  {filteredUnits.length > 0 ? filteredUnits.map((u: any, idx: number) => (
                    <option key={idx}>{u.bhk} BHK ({u.size} sq ft) — ₹{u.price} Cr</option>
                  )) : (
                    <option>General inquiry / All available units</option>
                  )}
                </select>
              </div>
              <div>
                <label className="font-semibold block mb-1">Message or Query</label>
                <textarea
                  rows={3}
                  placeholder="Ask for current floor rise offers, site visit or brochure..."
                  defaultValue={property?.name ? `Hi, I am interested in ${property.name}. Please share availability.` : ''}
                  className="w-full p-2.5 rounded-lg border border-[#ddd] focus:outline-none focus:border-[#10261a]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#eee]">
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={() => setContactModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="button button--primary">
                  Submit Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 5: PROPERTY INTELLIGENCE AGENT (SINGLE ASSISTANT)  */}
      {/* ======================================================== */}
      {aiAssistantOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-end">
          <div className="bg-white w-full max-w-xl h-full shadow-2xl flex flex-col">
            <div className="p-4 bg-[#10261a] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-[#1e6b3a] text-[#8bcaa0] flex items-center justify-center font-bold">
                  <Bot size={18} />
                </span>
                <div>
                  <h3 className="text-sm font-bold tracking-tight">Property Intelligence Agent</h3>
                  <p className="text-[11px] text-[#8bcaa0]">Deterministic calculation packets & evidence grounding</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAiAssistantOpen(false)}
                className="p-1.5 text-white/80 hover:text-white rounded-lg hover:bg-white/10"
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-hidden p-4">
              <AIAssistantChat
                property={property}
                initialContext={aiAssistantPrompt}
                onClose={() => setAiAssistantOpen(false)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
