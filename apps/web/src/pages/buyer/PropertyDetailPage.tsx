import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api, { propertyApi, wishlistApi, enquiryApi, intelligenceApi, routingApi, geocodingApi, formSchemaApi } from '../../services/api';
import { getSavedCommutes, saveCustomCommute, removeCustomCommute, SavedCommuteAnchor } from '../../services/commuteStore';
import { useAuth } from '../../context/AuthContext';
import { AIAssistantChat } from '../../components/assistant/AIAssistantChat';
import { PropertyMap } from '../../components/common/PropertyMap';
import { SectionAIAnalysis } from '../../components/intelligence/SectionAIAnalysis';
import { StandoutAIAnalysis } from '../../components/intelligence/StandoutAIAnalysis';
import { AdvisorReadCard } from '../../components/intelligence/AdvisorReadCard';
import { ReportMapConcernModal } from '../../components/common/ReportMapConcernModal';
import { extractPropertyPhotos, getPropertyCoverPhoto } from '../../utils/propertyMedia';
import { AuthorizedImage } from '../../components/common/AuthorizedImage';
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
  Video,
  AlertTriangle,
  LayoutGrid,
  Map as MapIcon,
  Plus,
  Route
} from 'lucide-react';

const NEIGHBOURHOOD_CATEGORIES = [
  'All', 'Metro stations', 'Bus stops', 'Schools', 'Groceries',
  'Pharmacies & clinics', 'Cafés & restaurants', 'Offices & IT parks',
  'Parks', 'Cycle tracks', 'Culture & leisure'
];

const SECTIONS = [
  { id: 'neighbourhood', label: 'Location', groupIds: ['neighbourhood', 'liveability', 'commute'] },
  { id: 'master-plan', label: 'Master plan', groupIds: ['master-plan'] },
  { id: 'towers', label: 'Towers/Blocks', groupIds: ['towers'] },
  { id: 'units', label: 'Unit plans & pricing', groupIds: ['units'] },
  { id: 'amenities', label: 'Facilities', groupIds: ['amenities', 'sustainability', 'safety'] },
  { id: 'developers', label: 'Developers', groupIds: ['developers'] }
];

export const PropertyDetailPage: React.FC = () => {
  const { id, propertyId: paramPropertyId } = useParams<{ id?: string; propertyId?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const propertyId = parseInt(id || paramPropertyId || '1', 10);
  const backToProjectsPath = location.pathname.startsWith('/customer') ? '/customer/properties' : '/directory';
  const { user, isAuthenticated } = useAuth();
  const { data: activeFormSchema } = useQuery({
    queryKey: ['form-schema-active'],
    queryFn: () => formSchemaApi.getActive().catch(() => null),
    enabled: Boolean(isAuthenticated),
    staleTime: 30_000,
  });
  const isBuyerVisible = (fieldKey: string): boolean => {
    const secs = activeFormSchema?.sections;
    if (!Array.isArray(secs)) return true;
    for (const s of secs) {
      const f = (s.fields || []).find((fld) => fld.field_key === fieldKey);
      if (f) return s.is_active !== false && f.is_active !== false && f.visible_to_buyers !== false;
    }
    return true;
  };
  const queryClient = useQueryClient();

  // Navigation and active section spy
  const [activeSection, setActiveSection] = useState('neighbourhood');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [surroundingsViewMode, setSurroundingsViewMode] = useState<'grid' | 'map'>('grid');
  const [customCommutes, setCustomCommutes] = useState<SavedCommuteAnchor[]>(() => getSavedCommutes());
  const [showAddCommute, setShowAddCommute] = useState(false);
  const [commuteSearchQuery, setCommuteSearchQuery] = useState('');
  const [commuteSuggestions, setCommuteSuggestions] = useState<any[]>([]);
  const [commuteSearching, setCommuteSearching] = useState(false);
  const [selectedCommuteDest, setSelectedCommuteDest] = useState<{
    name: string;
    lat?: number;
    lon?: number;
    source: 'builder' | 'custom';
  } | null>(null);
  const [selectedCommuteRoute, setSelectedCommuteRoute] = useState<any | null>(null);
  const [loadingCommuteRoute, setLoadingCommuteRoute] = useState(false);
  const [commuteRouteError, setCommuteRouteError] = useState<string | null>(null);
  const [computedCommuteMetrics, setComputedCommuteMetrics] = useState<Record<string, { time: number; distance: number }>>({});
  const [mapConcernOpen, setMapConcernOpen] = useState(false);
  const [selectedUnitBhk, setSelectedUnitBhk] = useState<string>('all');
  const [amenityFilter, setAmenityFilter] = useState<'All' | 'Indoor' | 'Outdoor'>('All');
  const [viewAllAmenities, setViewAllAmenities] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);

  // Modals state
  const [floorModalUnit, setFloorModalUnit] = useState<any | null>(null);
  const [galleryModalOpen, setGalleryModalOpen] = useState(false);
  const [masterPlanModalOpen, setMasterPlanModalOpen] = useState(false);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactConfig, setContactConfig] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [contactSuccess, setContactSuccess] = useState<string | null>(null);
  const [aiAssistantOpen, setAiAssistantOpen] = useState(false);
  const [aiAssistantPrompt, setAiAssistantPrompt] = useState<string>('');
  const [previewPublishing, setPreviewPublishing] = useState(false);
  const [previewPublishError, setPreviewPublishError] = useState<string | null>(null);
  const [previewPublishSuccess, setPreviewPublishSuccess] = useState<string | null>(null);

  // Surroundings 3-step rating modal (persisted per property on this device)
  const SURROUNDINGS_RATE_ITEMS = [
    { id: 'footpaths', label: 'Footpaths', subtitle: 'Condition, width and obstructions' },
    { id: 'pedestrian_safety', label: 'Pedestrian safety', subtitle: 'Crossings, lighting and traffic speed' },
    { id: 'parks', label: 'Parks', subtitle: 'Upkeep, shade and crowding' },
    { id: 'cycle_tracks', label: 'Cycle tracks', subtitle: 'Surface, lanes and how easy they are to reach' },
  ] as const;
  const SURROUNDINGS_STANDOUT_TAGS = [
    'Broken in stretches',
    'Blocked by parking',
    'Too narrow',
    'Well lit',
    'Good near the metro',
  ];
  const SURROUNDINGS_SCORE_OPTIONS = [
    { value: 1, label: 'Poor' },
    { value: 2, label: 'Fair' },
    { value: 3, label: 'Average' },
    { value: 4, label: 'Good' },
    { value: 5, label: 'Excellent' },
  ];
  type LocalSurroundingsRating = {
    itemId: string;
    score: number;
    tags: string[];
    comment: string;
    role: 'Resident' | 'Visitor';
    updatedAt: string;
  };
  const [localRatings, setLocalRatings] = useState<Record<string, LocalSurroundingsRating[]>>({});
  const [rateModalOpen, setRateModalOpen] = useState(false);
  const [rateStep, setRateStep] = useState<1 | 2 | 3>(1);
  const [rateItemId, setRateItemId] = useState<string>('');
  const [rateScore, setRateScore] = useState<number | null>(null);
  const [rateTags, setRateTags] = useState<string[]>([]);
  const [rateComment, setRateComment] = useState<string>('');
  const [rateRole, setRateRole] = useState<'Resident' | 'Visitor'>('Resident');

  useEffect(() => {
    if (propertyId <= 0) return;
    try {
      const raw = localStorage.getItem(`hiin_surroundings_ratings_${propertyId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          setLocalRatings(parsed);
          return;
        }
      }
      setLocalRatings({});
    } catch {
      setLocalRatings({});
    }
  }, [propertyId]);

  const getLocalRatingSummary = (itemId: string) => {
    const entries = localRatings[itemId] || [];
    if (entries.length === 0) return null;
    const avg = entries.reduce((sum, e) => sum + e.score, 0) / entries.length;
    return { avg: Number(avg.toFixed(1)), count: entries.length, latest: entries[entries.length - 1] };
  };

  const openRateModal = () => {
    setRateStep(1);
    setRateItemId('');
    setRateScore(null);
    setRateTags([]);
    setRateComment('');
    setRateRole('Resident');
    setRateModalOpen(true);
  };

  const toggleRateTag = (tag: string) => {
    setRateTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleRateSubmit = () => {
    if (!rateItemId || rateScore == null) return;
    const entry: LocalSurroundingsRating = {
      itemId: rateItemId,
      score: rateScore,
      tags: rateTags,
      comment: rateComment.trim(),
      role: rateRole,
      updatedAt: new Date().toISOString(),
    };
    setLocalRatings((prev) => {
      const next = {
        ...prev,
        [rateItemId]: [...(prev[rateItemId] || []), entry],
      };
      try {
        localStorage.setItem(`hiin_surroundings_ratings_${propertyId}`, JSON.stringify(next));
      } catch {
        /* ignore storage quota errors */
      }
      return next;
    });
    setRateStep(3);
  };

  const { data: wishlistItems = [] } = useQuery({
    queryKey: ['user-wishlist'],
    queryFn: () => wishlistApi.getWishlist(),
    enabled: isAuthenticated && propertyId > 0,
  });

  useEffect(() => {
    if (Array.isArray(wishlistItems)) {
      setIsSaved(wishlistItems.some((item: any) => item.property_id === propertyId || item.property?.id === propertyId));
    }
  }, [wishlistItems, propertyId]);

  const handleToggleSave = async () => {
    if (!isAuthenticated) {
      navigate('/customer/login');
      return;
    }
    if (saveBusy || propertyId <= 0) return;
    setSaveBusy(true);
    try {
      if (isSaved) {
        await wishlistApi.removeFromWishlist(propertyId);
        setIsSaved(false);
      } else {
        await wishlistApi.addToWishlist(propertyId);
        setIsSaved(true);
      }
      queryClient.invalidateQueries({ queryKey: ['user-wishlist'] });
    } catch {
      /* keep current state on error */
    } finally {
      setSaveBusy(false);
    }
  };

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

  const isBuilderViewer =
    user?.role === 'seller' ||
    (user?.id != null && property?.seller_id != null && property.seller_id === user.id);

  // Scroll spy on sections
  useEffect(() => {
    const handleScroll = () => {
      const scrollPos = window.scrollY + 120;
      for (const sec of SECTIONS) {
        const idsToCheck = sec.groupIds || [sec.id];
        for (const subId of idsToCheck) {
          const el = document.getElementById(subId);
          if (el) {
            const top = el.offsetTop;
            const height = el.offsetHeight;
            if (scrollPos >= top && scrollPos < top + height) {
              setActiveSection(sec.id);
              return;
            }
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

  const parseBhkNumber = (val: any): string => {
    if (val == null || val === '') return 'Unit';
    const str = String(val).trim();
    const m = str.match(/(\d+(?:\.\d+)?)/);
    return m ? `${m[1]} BHK` : str;
  };

  const allUnits = useMemo(() => {
    const rawConfigs =
      (Array.isArray(property?.modules_data?.unit_configurations) && property.modules_data.unit_configurations.length > 0
        ? property.modules_data.unit_configurations
        : property?.modules_data?.configurations) || [];
    if (!Array.isArray(rawConfigs)) return [];
    return rawConfigs.map((c: any, idx: number) => {
      const bhkLabel = parseBhkNumber(c.bhk);
      const rawPrice = c.price ?? c.price_cr ?? c.price_text;
      let formattedPrice = 'Price on request';
      if (rawPrice !== undefined && rawPrice !== null && String(rawPrice).trim() !== '') {
        const s = String(rawPrice).trim();
        if (/cr|lakh|₹/i.test(s)) {
          formattedPrice = s.startsWith('₹') ? s : `₹${s}`;
        } else {
          const num = Number(s);
          if (!Number.isNaN(num) && num >= 100000) {
            formattedPrice = num >= 10000000
              ? `₹${(num / 10000000).toFixed(2)} Cr+`
              : `₹${(num / 100000).toFixed(2)} L+`;
          } else {
            formattedPrice = `₹${s}${c.price_cr ? ' Cr+' : ''}`;
          }
        }
      }
      const sizeVal = c.area || c.sbu_sqft || c.carpet_area || c.carpet_sqft || 0;
      return {
        id: `unit-${bhkLabel}-${idx}`,
        bhk: bhkLabel,
        label: c.label || '',
        facing: c.facing || '—',
        size: sizeVal,
        price: formattedPrice,
        towers: c.blocks_available || c.tower || '',
        image: c.floor_plan_image || c.image || '',
        facts: [
          c.carpet_area || c.carpet_sqft ? `${c.carpet_area || c.carpet_sqft}` : '—',
          c.balcony_area || c.balcony_sqft ? `${c.balcony_area || c.balcony_sqft}` : '—',
          c.common_area_share || c.sbu_sqft ? `${c.common_area_share || c.sbu_sqft}` : '—',
          c.land_share || c.uds_sqft ? `${c.land_share || c.uds_sqft}` : '—',
        ],
      };
    });
  }, [property]);

  const unitBhkOptions = useMemo(() => {
    const set = new Set<string>();
    allUnits.forEach((u: any) => {
      if (u.bhk) set.add(u.bhk);
    });
    return Array.from(set);
  }, [allUnits]);

  const filteredUnits = useMemo(() => {
    if (selectedUnitBhk === 'all') return allUnits;
    return allUnits.filter((u: any) => u.bhk === selectedUnitBhk || u.bhk === `${selectedUnitBhk} BHK`);
  }, [selectedUnitBhk, allUnits]);

  const rawAmenities = useMemo(() => {
    const items: Array<{ name: string; icon: string; type: 'Indoor' | 'Outdoor'; location: string; details: boolean }> = [];
    const seen = new Set<string>();
    const addAmenity = (name: string, type: 'Indoor' | 'Outdoor', location = '') => {
      const key = name.trim().toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      items.push({ name: name.trim(), icon: 'smart', type, location, details: Boolean(location) });
    };

    const indoor = property?.modules_data?.indoor_amenities as Record<string, any> | undefined;
    if (indoor && typeof indoor === 'object') {
      const indoorLabels: Record<string, string> = {
        multipurposeHall: 'Multipurpose Hall',
        indoorGym: 'Indoor Gym',
        gamesRoom: 'Indoor Games Room',
        coWorking: 'Co-working Space',
      };
      Object.entries(indoorLabels).forEach(([k, label]) => {
        const entry = indoor[k];
        if (entry?.available) {
          const loc = [entry.floor, entry.desc].filter(Boolean).join(' · ');
          addAmenity(label, 'Indoor', loc);
        }
      });
    }

    const outdoor = property?.modules_data?.outdoor_amenities as Record<string, any> | undefined;
    if (outdoor && typeof outdoor === 'object') {
      if (outdoor.centralGreenArea) addAmenity('Central Green & Park', 'Outdoor', `${outdoor.centralGreenArea}`);
      if (outdoor.joggingTrackMeters) addAmenity('Jogging Track', 'Outdoor', `${outdoor.joggingTrackMeters} m`);
      if (outdoor.clubhouseSqFt) addAmenity('Clubhouse', 'Indoor', `${Number(outdoor.clubhouseSqFt).toLocaleString()} sq ft`);
      if (outdoor.swimmingPool) addAmenity('Swimming Pool', 'Outdoor', 'Available');
      if (outdoor.sportsCourts) addAmenity('Sports Courts', 'Outdoor', `${outdoor.sportsCourts}`);
      if (outdoor.childrensPlayArea) addAmenity("Children's Play Area", 'Outdoor', 'Available');
      if (outdoor.amphitheatre) addAmenity('Amphitheatre', 'Outdoor', 'Available');
      if (outdoor.seniorCitizenZone) addAmenity('Senior Citizen Zone', 'Outdoor', 'Available');
      if (outdoor.petPark) addAmenity('Pet Park', 'Outdoor', 'Available');
    }

    if (Array.isArray(property?.amenities)) {
      property.amenities.forEach((a: any) => {
        if (typeof a === 'string') {
          addAmenity(a, 'Indoor', '');
        } else if (a?.name) {
          addAmenity(a.name, a.type === 'Outdoor' ? 'Outdoor' : 'Indoor', a.location || '');
        }
      });
    }

    return items;
  }, [property]);

  const filteredAmenities = useMemo(() => {
    let list = rawAmenities;
    if (amenityFilter !== 'All') {
      list = list.filter(a => a.type === amenityFilter);
    }
    return viewAllAmenities ? list : list.slice(0, 8);
  }, [amenityFilter, viewAllAmenities, rawAmenities]);

  const builderPoints = useMemo(() => {
    const pts = property?.modules_data?.neighborhood_points;
    if (!Array.isArray(pts)) return [];
    return pts.filter((p: any) => p && p.show_on_public_page !== false);
  }, [property]);

  const mapBuilderCatToPill = (cat?: string): string => {
    switch ((cat || '').toLowerCase()) {
      case 'metro': return 'Metro stations';
      case 'bus': return 'Bus stops';
      case 'school':
      case 'college': return 'Schools';
      case 'grocery': return 'Groceries';
      case 'hospital':
      case 'pharmacy': return 'Pharmacies & clinics';
      case 'restaurant': return 'Cafés & restaurants';
      case 'office': return 'Offices & IT parks';
      case 'park': return 'Parks';
      default: return 'Culture & leisure';
    }
  };

  const mapOsmToPill = (cat?: string, ptype?: string): string => {
    const t = (ptype || '').toLowerCase();
    const c = (cat || '').toLowerCase();
    if (t.includes('station') || t.includes('subway')) return 'Metro stations';
    if (t.includes('bus') || c.includes('transport')) return 'Bus stops';
    if (c.includes('education') || t.includes('school') || t.includes('college') || t.includes('university')) return 'Schools';
    if (c.includes('daily') || t.includes('supermarket') || t.includes('grocery') || t.includes('convenience') || t.includes('mall')) return 'Groceries';
    if (c.includes('health') || t.includes('hospital') || t.includes('clinic') || t.includes('pharmacy')) return 'Pharmacies & clinics';
    if (t.includes('restaurant') || t.includes('cafe') || t.includes('food')) return 'Cafés & restaurants';
    if (t.includes('park') || t.includes('garden')) return 'Parks';
    if (t.includes('cycle')) return 'Cycle tracks';
    return 'Culture & leisure';
  };

  const osmPoisForMap = useMemo(() => {
    const cats = property?.surroundings?.categories;
    if (!cats || typeof cats !== 'object') return [];
    const list: any[] = [];
    Object.entries(cats as Record<string, any[]>).forEach(([cat, items]) => {
      if (!Array.isArray(items)) return;
      items.forEach((it: any) => {
        if (it?.name && it?.latitude != null && it?.longitude != null) {
          list.push({
            id: it.place_id || it.id || it.name,
            name: it.name,
            category: cat,
            type: it.type,
            latitude: Number(it.latitude),
            longitude: Number(it.longitude),
            distance_meters: it.distance_meters,
            distance_km: it.distance_km,
          });
        }
      });
    });
    return list;
  }, [property]);

  const { connectivityPoisForMap, unpinnedBuilderPlaces } = useMemo(() => {
    const builderMapped: any[] = [];
    const unpinned: string[] = [];
    const builderNames = new Set<string>();

    const osmByName = new Map<string, any>();
    osmPoisForMap.forEach((o) => {
      osmByName.set(String(o.name || '').trim().toLowerCase(), o);
    });

    const relevantBuilderPts = builderPoints.filter((p: any) => {
      const pt = (p.point_type || 'neighbourhood').toLowerCase();
      return pt === 'neighbourhood' || pt === 'commute';
    });

    relevantBuilderPts.forEach((p: any, idx: number) => {
      const name = String(p.name || '').trim();
      if (!name) return;
      const lower = name.toLowerCase();
      const osmMatch = osmByName.get(lower);
      const lat = p.latitude ?? p.lat ?? osmMatch?.latitude;
      const lon = p.longitude ?? p.lon ?? osmMatch?.longitude;

      if (lat != null && lon != null && !Number.isNaN(Number(lat)) && !Number.isNaN(Number(lon))) {
        builderNames.add(lower);
        const distKm = p.road_distance_km ?? p.distance_km ?? p.distance ?? osmMatch?.distance_km;
        builderMapped.push({
          id: p.id || `builder-poi-${idx}`,
          name,
          category: mapBuilderCatToPill(p.category),
          type: p.category || osmMatch?.type,
          latitude: Number(lat),
          longitude: Number(lon),
          distance_km: distKm != null ? Number(distKm) : undefined,
          distance_meters: distKm != null ? Math.round(Number(distKm) * 1000) : osmMatch?.distance_meters,
          source: 'builder' as const,
          note: p.note || 'Mentioned by builder',
        });
      } else {
        unpinned.push(name);
      }
    });

    const osmFiltered = osmPoisForMap
      .filter((o) => !builderNames.has(String(o.name || '').trim().toLowerCase()))
      .map((o) => ({ ...o, source: 'osm' as const }));

    return {
      connectivityPoisForMap: [...builderMapped, ...osmFiltered],
      unpinnedBuilderPlaces: unpinned,
    };
  }, [builderPoints, osmPoisForMap]);

  const displayedPlaces: [string, string, string][] = useMemo(() => {
    const out: [string, string, string][] = [];
    const seen = new Set<string>();

    const neighbourhoodPts = builderPoints.filter((p: any) => (p.point_type || 'neighbourhood') === 'neighbourhood');
    if (neighbourhoodPts.length > 0) {
      const filtered = selectedCategory === 'All'
        ? neighbourhoodPts
        : neighbourhoodPts.filter((p: any) => mapBuilderCatToPill(p.category) === selectedCategory);
      filtered.forEach((p: any) => {
        const timePart = !p.route_unavailable && p.driving_minutes != null ? `${p.driving_minutes} min drive` : null;
        const subtitle = [p.category, p.note, timePart].filter(Boolean).join(' · ') || 'Nearby place';
        const dist = p.route_unavailable || p.road_distance_km == null ? '—' : `${p.road_distance_km}`;
        const key = String(p.name || '').toLowerCase();
        if (key && !seen.has(key)) {
          seen.add(key);
          out.push([p.name, subtitle, dist]);
        }
      });
    } else {
      const np = (property?.modules_data?.neighbourhood_places || {}) as Record<string, [string, string, string][]>;
      if (selectedCategory === 'All') {
        Object.values(np).forEach((arr) => {
          if (Array.isArray(arr)) {
            arr.forEach((item) => {
              if (Array.isArray(item) && item[0] && !seen.has(item[0].toLowerCase())) {
                seen.add(item[0].toLowerCase());
                out.push(item);
              }
            });
          }
        });
      } else {
        const arr = np[selectedCategory] || (selectedCategory === 'Groceries' ? np['Daily Needs'] : undefined);
        if (Array.isArray(arr)) {
          arr.forEach((item) => {
            if (Array.isArray(item) && item[0] && !seen.has(item[0].toLowerCase())) {
              seen.add(item[0].toLowerCase());
              out.push(item);
            }
          });
        }
      }
    }

    // Also surface real persisted OpenStreetMap places from property.surroundings.categories
    const osmCats = property?.surroundings?.categories;
    if (osmCats && typeof osmCats === 'object') {
      const osmMatches: Array<{ name: string; subtitle: string; dist: string; distNum: number }> = [];
      Object.entries(osmCats as Record<string, any[]>).forEach(([cat, items]) => {
        if (!Array.isArray(items)) return;
        items.forEach((it: any) => {
          if (!it?.name) return;
          const pill = mapOsmToPill(cat, it.type);
          if (selectedCategory !== 'All' && pill !== selectedCategory) return;
          const key = String(it.name).toLowerCase();
          if (seen.has(key)) return;
          seen.add(key);
          const distNum = Number(it.distance_km ?? 99);
          const sub = [it.type ? String(it.type).replace(/_/g, ' ') : cat, 'OpenStreetMap'].filter(Boolean).join(' · ');
          osmMatches.push({ name: it.name, subtitle: sub, dist: it.distance_km != null ? `${it.distance_km}` : '—', distNum });
        });
      });
      osmMatches.sort((a, b) => a.distNum - b.distNum);
      osmMatches.slice(0, selectedCategory === 'All' ? 12 : 8).forEach((m) => {
        out.push([m.name, m.subtitle, m.dist]);
      });
    }

    return out;
  }, [property, selectedCategory, builderPoints]);

  const liveabilityPoints = useMemo(
    () => builderPoints.filter((p: any) => p.point_type === 'liveability'),
    [builderPoints]
  );

  const commutePlacesList = useMemo(() => {
    const fromBuilder = builderPoints
      .filter((p: any) => p.point_type === 'commute')
      .map((p: any) => ({
        name: p.name,
        category: p.category || 'Commute',
        subtitle: p.note || '',
        lat: p.lat ?? p.latitude,
        lon: p.lon ?? p.longitude,
        source: 'builder' as const,
        duration_mins: (p.route_unavailable ? null : p.driving_minutes) ?? computedCommuteMetrics[p.name]?.time ?? null,
        distance_km: (p.route_unavailable ? null : p.road_distance_km) ?? computedCommuteMetrics[p.name]?.distance ?? null,
      }));
    const legacy = ((property?.modules_data?.commute_places as any[]) || (property?.modules_data?.commute_hubs as any[]) || []).map((p: any) => ({
      ...p,
      source: 'builder' as const,
      duration_mins: p.time ?? p.duration_mins ?? p.time_mins ?? computedCommuteMetrics[p.name]?.time ?? null,
      distance_km: p.distance ?? p.distance_km ?? p.road_distance_km ?? computedCommuteMetrics[p.name]?.distance ?? null,
    }));
    const customMapped = customCommutes.map((c) => ({
      id: c.id,
      name: c.name,
      category: c.type || 'Custom',
      subtitle: c.address || 'Added by you',
      lat: c.lat,
      lon: c.lng,
      source: 'custom' as const,
      duration_mins: c.estimated_duration_mins ?? computedCommuteMetrics[c.name]?.time ?? null,
      distance_km: c.road_distance_km ?? computedCommuteMetrics[c.name]?.distance ?? null,
    }));
    return [...fromBuilder, ...legacy, ...customMapped];
  }, [builderPoints, property, customCommutes, computedCommuteMetrics]);

  useEffect(() => {
    if (!showAddCommute) return;
    const q = commuteSearchQuery.trim();
    if (q.length < 2) {
      setCommuteSuggestions([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setCommuteSearching(true);
      try {
        const res = await geocodingApi.autocomplete(
          q,
          8,
          undefined,
          property?.latitude != null ? Number(property.latitude) : undefined,
          property?.longitude != null ? Number(property.longitude) : undefined
        );
        const list = Array.isArray(res) ? res : Array.isArray((res as any)?.results) ? (res as any).results : [];
        setCommuteSuggestions(list);
      } catch {
        setCommuteSuggestions([]);
      } finally {
        setCommuteSearching(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [commuteSearchQuery, showAddCommute, property?.city]);

  const handleSelectCommuteDestination = async (dest: {
    name: string;
    lat?: number;
    lon?: number;
    latitude?: number;
    longitude?: number;
    source?: 'builder' | 'custom';
  }) => {
    const destLatRaw = dest.lat ?? dest.latitude;
    const destLonRaw = dest.lon ?? dest.longitude;
    setSelectedCommuteDest({
      name: dest.name,
      lat: destLatRaw != null ? Number(destLatRaw) : undefined,
      lon: destLonRaw != null ? Number(destLonRaw) : undefined,
      source: dest.source || 'builder',
    });
    setCommuteRouteError(null);
    const originLat = Number(property?.latitude);
    const originLon = Number(property?.longitude);
    if (!Number.isFinite(originLat) || !Number.isFinite(originLon) || (originLat === 0 && originLon === 0)) {
      setSelectedCommuteRoute(null);
      setCommuteRouteError('Project coordinates are not set yet.');
      return;
    }
    setLoadingCommuteRoute(true);
    try {
      let targetLat = destLatRaw != null ? Number(destLatRaw) : NaN;
      let targetLon = destLonRaw != null ? Number(destLonRaw) : NaN;
      if (!Number.isFinite(targetLat) || !Number.isFinite(targetLon)) {
        const q = property?.city ? `${dest.name}, ${property.city}` : dest.name;
        const geoRes = await geocodingApi.searchAddress(q, 1);
        const first = Array.isArray(geoRes) ? geoRes[0] : (geoRes as any)?.results?.[0];
        if (first) {
          targetLat = Number(first.lat ?? first.latitude);
          targetLon = Number(first.lon ?? first.longitude);
        }
      }
      if (!Number.isFinite(targetLat) || !Number.isFinite(targetLon)) {
        setSelectedCommuteRoute(null);
        setCommuteRouteError(`Could not locate "${dest.name}" on the map.`);
        return;
      }
      const routeRes = await routingApi.computeRoute({
        origin_lat: originLat,
        origin_lon: originLon,
        dest_lat: targetLat,
        dest_lon: targetLon,
        destination_name: dest.name,
      });
      setSelectedCommuteRoute(routeRes);
      if (routeRes?.road_distance_km != null && routeRes?.estimated_duration_mins != null) {
        setComputedCommuteMetrics((prev) => ({
          ...prev,
          [dest.name]: {
            time: Math.round(Number(routeRes.estimated_duration_mins)),
            distance: Number(routeRes.road_distance_km),
          },
        }));
        if (dest.source === 'custom') {
          const updatedCustom = saveCustomCommute({
            name: dest.name,
            lat: targetLat,
            lng: targetLon,
            type: 'Custom',
            road_distance_km: Number(routeRes.road_distance_km),
            estimated_duration_mins: Math.round(Number(routeRes.estimated_duration_mins)),
            straight_line_distance_km: routeRes.straight_line_distance_km != null ? Number(routeRes.straight_line_distance_km) : undefined,
          });
          setCustomCommutes(updatedCustom);
        }
      }
    } catch {
      setSelectedCommuteRoute(null);
      setCommuteRouteError('Could not calculate road route right now.');
    } finally {
      setLoadingCommuteRoute(false);
    }
  };

  const handlePickCommuteSuggestion = (sugg: any) => {
    const label = String(sugg.name || sugg.display_name || commuteSearchQuery).split(',')[0].trim();
    const lat = Number(sugg.lat ?? sugg.latitude);
    const lon = Number(sugg.lon ?? sugg.longitude);
    if (!label || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const nextList = saveCustomCommute({
      name: label,
      lat,
      lng: lon,
      type: sugg.type || 'Custom',
      address: sugg.display_name || undefined,
    });
    setCustomCommutes(nextList);
    setCommuteSearchQuery('');
    setCommuteSuggestions([]);
    setShowAddCommute(false);
    handleSelectCommuteDestination({
      name: label,
      lat,
      lon,
      source: 'custom',
    });
  };

  const handleRemoveCustomCommute = (id: string, name: string) => {
    const nextList = removeCustomCommute(id);
    setCustomCommutes(nextList);
    if (selectedCommuteDest?.name === name) {
      setSelectedCommuteDest(null);
      setSelectedCommuteRoute(null);
      setCommuteRouteError(null);
    }
  };

  const sustainabilityFeatures = useMemo(() => {
    const list: Array<{ name: string; detail?: string; unavailable?: boolean }> = [];
    const sust = property?.modules_data?.sustainability as Record<string, any> | undefined;
    const entries = [
      { key: 'solarPower', name: 'Solar Power' },
      { key: 'rainwater', name: 'Rainwater Harvesting' },
      { key: 'stp', name: 'Sewage Treatment Plant (STP)' },
      { key: 'evCharging', name: 'EV Charging Infrastructure' },
    ];
    entries.forEach(({ key, name }) => {
      const val = sust && typeof sust === 'object' && !Array.isArray(sust) ? sust[key] : null;
      if (val) {
        list.push({ name, detail: String(val), unavailable: false });
      } else {
        list.push({ name, unavailable: true });
      }
    });
    const legacy = (property?.modules_data?.sustainability_features as any[]) || [];
    legacy.forEach((item: any) => {
      if (item?.name) list.push(item);
    });
    return list;
  }, [property]);

  const safetyFeatures = useMemo(() => {
    const list: Array<{ name: string; detail?: string; unavailable?: boolean }> = [];
    const saf = property?.modules_data?.safety as Record<string, any> | undefined;
    const entries = [
      { key: 'mannedSecurity24x7', name: '24x7 Manned Security', fmt: () => 'Active' },
      { key: 'cctvCoverage', name: 'CCTV Coverage', fmt: (v: any) => String(v) },
      { key: 'accessControl', name: 'Access Control', fmt: (v: any) => String(v) },
      { key: 'fireNocStatus', name: 'Fire Safety NOC', fmt: (v: any) => String(v) },
      { key: 'seismicZone', name: 'Seismic Zone Compliance', fmt: (v: any) => String(v) },
      { key: 'powerBackup', name: 'Power Backup', fmt: (v: any) => String(v) },
      { key: 'balconyRailingHeightM', name: 'Balcony Railing Height', fmt: (v: any) => `${v} m` },
    ];
    entries.forEach(({ key, name, fmt }) => {
      const val = saf && typeof saf === 'object' && !Array.isArray(saf) ? saf[key] : null;
      if (val) {
        list.push({ name, detail: fmt(val), unavailable: false });
      } else {
        list.push({ name, unavailable: true });
      }
    });
    const legacy = (property?.modules_data?.safety_features as any[]) || [];
    legacy.forEach((item: any) => {
      if (item?.name) list.push(item);
    });
    return list;
  }, [property]);

  // Dynamic fields with fallback to Property 1 defaults
  const projectName = property?.name || 'Property details';
  const hasRera = isBuyerVisible('rera_number') && Boolean(
    String(property?.survey_number || '').startsWith('P0') ||
      property?.survey_number ||
      (property as any)?.rera_number
  );
  const projectRera = String(property?.survey_number || '').startsWith('P0')
    ? `RERA ${property?.survey_number}`
    : (property?.survey_number ? String(property.survey_number) : ((property as any)?.rera_number ? `RERA ${(property as any).rera_number}` : 'RERA not registered'));
  const hasAcreage = Boolean(
    property?.modules_data?.master_plan?.acreage ||
      (property?.area_unit && property.area_unit.toLowerCase().includes('acre'))
  );
  const projectLocality = property
    ? `${property.locality || ''}, ${property.city || ''} · by ${property.seller_name || ''}`
    : 'Not provided';
  const projectPrice = useMemo(() => {
    if (property?.asking_price) return property.asking_price;
    const rawConfigs = Array.isArray(property?.modules_data?.unit_configurations)
      ? property.modules_data.unit_configurations
      : [];
    const prices = rawConfigs
      .map((u: any) => Number(String(u?.price ?? '').replace(/[^0-9.]/g, '')))
      .filter((n: number) => Number.isFinite(n) && n > 0);
    if (prices.length > 0) {
      const minP = Math.min(...prices);
      const maxP = Math.max(...prices);
      const fmt = (n: number) => (n >= 10000000 ? `₹${(n / 10000000).toFixed(2).replace(/\.00$/, '')} Cr` : n >= 100000 ? `₹${(n / 100000).toFixed(2).replace(/\.00$/, '')} L` : `₹${n.toLocaleString()}`);
      return minP === maxP ? fmt(minP) : `${fmt(minP)} – ${fmt(maxP)}`;
    }
    const baseRate = property?.modules_data?.pricing_breakdown?.base_rate;
    if (baseRate) return `₹${Number(baseRate).toLocaleString()} / sq ft`;
    return 'Not provided';
  }, [property]);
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
  const resolvedPhotos = useMemo(() => extractPropertyPhotos(property), [property]);
  const heroPhoto = getPropertyCoverPhoto(property) || '/design/hero.jpeg';
  const masterPlanUrl =
    property?.site_plan_url ||
    property?.modules_data?.master_plan?.images?.[0]?.url ||
    property?.modules_data?.media_slots?.master_plan_images?.[0]?.url ||
    '';
  const masterSidePhotos = resolvedPhotos.slice(0, 3);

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
    <div className="bg-white text-[#111111]">
      {/* Detail Page Hero Header Container */}
      <div className="page-container" style={{ paddingTop: '24px' }}>
        {property && property.status !== 'published' && (
          <div className="mb-4 px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium space-y-2" data-testid="draft-preview-banner">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                <strong>Preview mode (Draft):</strong> This is how customers will see your listing. When everything looks good, click <strong>Publish Listing</strong> to go live immediately.
              </span>
              <div className="flex items-center gap-3 shrink-0">
                <Link to={`/builder/properties/${property.id}/edit`} className="underline font-semibold">
                  Back to Builder Editor
                </Link>
                {(user?.role === 'seller' || user?.role === 'admin') && (
                  <button
                    type="button"
                    disabled={previewPublishing}
                    onClick={async () => {
                      setPreviewPublishing(true);
                      setPreviewPublishError(null);
                      setPreviewPublishSuccess(null);
                      try {
                        await propertyApi.publishProperty(property.id, (property as any).version);
                        setPreviewPublishSuccess('Published live! Your listing is now visible to customers.');
                        queryClient.invalidateQueries({ queryKey: ['property', propertyId] });
                        queryClient.invalidateQueries({ queryKey: ['directory-properties'] });
                        queryClient.invalidateQueries({ queryKey: ['landing-properties'] });
                      } catch (err: any) {
                        const detail = err?.response?.data?.detail;
                        if (detail?.missing && Array.isArray(detail.missing)) {
                          const labels = detail.missing.map((m: any) => m.label || m.key || m).join(', ');
                          setPreviewPublishError(`Complete required fields in Builder Editor before publishing: ${labels}`);
                        } else {
                          setPreviewPublishError(typeof detail === 'string' ? detail : detail?.message || 'Could not publish listing.');
                        }
                      } finally {
                        setPreviewPublishing(false);
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-md bg-[#10261a] hover:bg-[#1e6b3a] text-white font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {previewPublishing ? 'Publishing...' : 'Publish Listing'}
                  </button>
                )}
              </div>
            </div>
            {previewPublishError && (
              <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-800">
                {previewPublishError}
              </div>
            )}
          </div>
        )}
        {previewPublishSuccess && (
          <div className="mb-4 px-4 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
            {previewPublishSuccess}
          </div>
        )}
        {/* Breadcrumb + Title */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4">
          <div>
            <Link to={backToProjectsPath} className="text-xs text-[#5c5c5c] hover:text-[#111111] inline-flex items-center gap-1 mb-2 font-medium">
              ← Back to all projects
            </Link>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-3xl font-heading font-bold tracking-tight text-[#111111]">
                {projectName}
              </h1>
              {isBuyerVisible('rera_number') && (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                    hasRera
                      ? 'bg-[#eef7f1] text-[#1e6b3a] border-[#bfddc9]'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {projectRera}
                </span>
              )}
            </div>
            <p className="text-xs text-[#5c5c5c] mt-1">
              {projectLocality}
            </p>
            {isBuyerVisible('overview') && (property?.overview || property?.description) && (
              <div className={`description max-w-2xl mt-2 ${descExpanded ? 'is-expanded' : ''}`}>
                <p className="text-sm text-[#444] leading-relaxed">
                  {property.overview || property.description}
                </p>
                <button
                  type="button"
                  onClick={() => setDescExpanded((v) => !v)}
                  className="text-button read-more text-xs mt-1 cursor-pointer"
                >
                  {descExpanded ? '− Show less' : '+ Read more'}
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isBuilderViewer ? (
              <>
                <button
                  type="button"
                  onClick={handleToggleSave}
                  disabled={saveBusy}
                  className="px-4 py-2.5 rounded-md border border-[#ddd] bg-white text-xs font-semibold text-[#111] hover:bg-[#f7f7f7] flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Bookmark size={15} fill={isSaved ? '#111111' : 'none'} />
                  <span>{isSaved ? 'Saved' : 'Save project'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setContactModalOpen(true)}
                  className="px-4 py-2.5 rounded-md bg-[#111111] text-white text-xs font-semibold hover:bg-[#27272a] flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <PhoneCall size={14} />
                  <span>Talk to the developer</span>
                </button>
              </>
            ) : (
              user?.id != null &&
              property?.seller_id === user.id && (
                <Link
                  to={`/builder/properties/${property.id}/edit`}
                  className="px-4 py-2 rounded-md border border-[#ddd] bg-white text-xs font-semibold text-[#111] hover:bg-[#f7f7f7] flex items-center gap-1.5 transition-colors"
                >
                  <span>Edit Listing</span>
                </Link>
              )
            )}
          </div>
        </div>

        {/* Top Gallery Banner matching client portal */}
        <div className="hero">
          <AuthorizedImage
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
        <p className="mt-2 text-[11px] text-[#6b7280]">
          Project details, plans and prices provided by the builder.
        </p>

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
            <p><Layers size={18} /> {hasAcreage ? 'Acres' : 'Site Area'}</p>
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
          {/* SECTION 1: LOCATION (Surroundings, Liveability, Commute) */}
          {/* ======================================================== */}
          <section id="neighbourhood" className="neighbourhood">
            <div className="mb-6">
              <h2 className="text-3xl font-heading font-bold text-[#111111]">Location</h2>
              <p className="text-xs text-[#5c5c5c] mt-1">
                Get to know the address, neighbourhood and the area around {projectName}.
              </p>
              <div className="pills mt-4" aria-label="Location subsections">
                <button type="button" className="pill" onClick={() => scrollToSection('neighbourhood')}>
                  Connectivity
                </button>
                <button type="button" className="pill" onClick={() => scrollToSection('liveability')}>
                  Surroundings
                </button>
                <button type="button" className="pill" onClick={() => scrollToSection('commute')}>
                  My Commute
                </button>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
              <div className="space-y-1">
                <h3 className="text-xl font-heading font-bold text-[#111111]">Connectivity</h3>
                <p className="text-xs text-[#5c5c5c]">
                  Explore transport links and everyday essentials, and see how far each place is from the main gate.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setMapConcernOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold cursor-pointer"
                >
                  <AlertTriangle size={13} />
                  <span>Report Map / Area Concern</span>
                </button>
                <div className="view-toggle" role="group" aria-label="Surroundings view mode">
                  <button
                    type="button"
                    aria-label="Grid view"
                    onClick={() => setSurroundingsViewMode('grid')}
                    className={`icon-button ${surroundingsViewMode === 'grid' ? 'selected' : ''}`}
                  >
                    <LayoutGrid size={16} />
                  </button>
                  <button
                    type="button"
                    aria-label="Map view"
                    onClick={() => setSurroundingsViewMode('map')}
                    className={`icon-button ${surroundingsViewMode === 'map' ? 'selected' : ''}`}
                  >
                    <MapIcon size={16} />
                  </button>
                </div>
              </div>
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

            {/* Place Cards Grid or Interactive Map */}
            {surroundingsViewMode === 'map' ? (
              <div className="space-y-2">
                <div className="rounded-xl overflow-hidden border border-[#e5e7eb] bg-white">
                  <PropertyMap
                    latitude={Number(property?.latitude || 0)}
                    longitude={Number(property?.longitude || 0)}
                    propertyName={projectName}
                    pois={connectivityPoisForMap}
                    height="360px"
                  />
                </div>
                {unpinnedBuilderPlaces.length > 0 && (
                  <p className="text-[11px] text-[#5c5c5c] px-1">
                    <strong>Builder-mentioned places (no map coordinates):</strong> {unpinnedBuilderPlaces.join(', ')}
                  </p>
                )}
              </div>
            ) : displayedPlaces.length > 0 ? (
              <div className="place-cards">
                {displayedPlaces.map(([name, subtitle, distance]) => {
                  const auditMatch = Array.isArray(property?.surroundings?.audit?.claim_audits)
                    ? property.surroundings.audit.claim_audits.find(
                        (a: any) => String(a?.name || '').toLowerCase() === String(name).toLowerCase()
                      )
                    : null;
                  const auditLabel =
                    auditMatch?.audit_status === 'confirmed'
                      ? 'Confirmed in OSM'
                      : auditMatch?.audit_status === 'distance_wrong'
                      ? `OSM: ${auditMatch.osm_km} km`
                      : auditMatch?.audit_status === 'ambiguous'
                      ? 'Name did not match'
                      : auditMatch?.audit_status === 'not_found'
                      ? `Not found in open data (${auditMatch.category_confidence || 'low'} conf.)`
                      : null;
                  const auditCls =
                    auditMatch?.audit_status === 'confirmed'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : auditMatch?.audit_status === 'distance_wrong'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-slate-100 text-slate-700 border-slate-200';
                  return (
                    <article key={name} className="place-card">
                      <div className="place-copy">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 title={name}>{name}</h3>
                          {auditLabel && (
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${auditCls}`}>
                              {auditLabel}
                            </span>
                          )}
                        </div>
                        <p>{subtitle}</p>
                      </div>
                      <div className="distance">
                        <div>
                          <strong>{String(distance).replace(/\s*km$/i, '')}</strong>
                          {distance !== '—' && <span>km</span>}
                        </div>
                        <small>{distance === '—' ? 'distance n/a' : 'approx. straight-line distance'}</small>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                No surroundings places added for this category yet.
              </div>
            )}

            {/* Persisted OpenStreetMap Discovery & Category Confidence */}
            {property?.surroundings?.status === 'ok' ? (
              <div className="mt-5 p-4 rounded-xl border border-[#e5e5e5] bg-white space-y-3" data-testid="osm-surroundings-panel">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#111111]">OpenStreetMap Surroundings Discovery</h3>
                    <p className="text-[11px] text-[#5c5c5c]">
                      {property.surroundings.total_pois || 0} places mapped within 5 km · Distances are approx. straight-line distance
                      {property.surroundings.regional_sanity_downgraded ? ' · Low regional coverage (confidence downgraded)' : ''}
                    </p>
                  </div>
                  <span className="text-[11px] text-[#5c5c5c]">
                    {property.surroundings.attribution || '© OpenStreetMap contributors'}
                  </span>
                </div>

                {property.surroundings.category_scores && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {Object.entries(property.surroundings.category_scores as Record<string, any>).map(([cat, info]) => (
                      <div key={cat} className="p-2.5 rounded-lg border border-[#eee] bg-[#fcfcfc] text-xs">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-[#111] truncate">{cat}</span>
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            info?.data_confidence === 'high'
                              ? 'bg-emerald-100 text-emerald-800'
                              : info?.data_confidence === 'medium'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}>
                            {info?.data_confidence || 'low'} conf.
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5c5c5c] mt-1">
                          {info?.count_5km ? `${info.count_5km} in 5 km · Score ${info.score ?? '—'}/100` : 'No data in open data'}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {Array.isArray(property.surroundings.audit?.omitted_by_builder) &&
                  property.surroundings.audit.omitted_by_builder.length > 0 && (
                    <div className="pt-2 border-t border-[#eee]">
                      <p className="text-[11px] font-semibold text-[#333] mb-1.5">
                        Additional nearby places in open data (within 1.5 km, approx. straight-line distance):
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {property.surroundings.audit.omitted_by_builder.slice(0, 6).map((item: any) => (
                          <span
                            key={item.place_id || item.name}
                            className="px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 text-[11px] text-[#111]"
                          >
                            {item.name} · {item.category} ({item.distance_km} km)
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
              </div>
            ) : (
              <div className="mt-5 p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600" data-testid="surroundings-preparing">
                Surroundings are being prepared
              </div>
            )}

            <SectionAIAnalysis
              propertyId={propertyId}
              sectionId="neighbourhood"
              onAskFollowUp={handleAskFollowUp}
            />
          </section>

          {/* ======================================================== */}
          {/* SECTION 2: SURROUNDINGS (FORMERLY LIVEABILITY)           */}
          {/* ======================================================== */}
          <section id="liveability" className="liveability">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
              <div className="space-y-1">
                <h2 className="text-2xl font-heading font-bold text-[#111111]">Surroundings</h2>
                <p className="text-xs text-[#5c5c5c]">
                  What daily life around the project feels like: parks, footpaths, cycling, safety, noise and air.
                </p>
              </div>
              <button
                type="button"
                onClick={openRateModal}
                className="button button--secondary button--sm whitespace-nowrap self-start sm:self-auto"
                data-testid="rate-surroundings-btn"
              >
                Rate surroundings
              </button>
            </div>

            {((property as any)?.air_quality?.us_aqi != null ||
              (Array.isArray(property?.modules_data?.liveability_ratings) && property.modules_data.liveability_ratings.length > 0) ||
              liveabilityPoints.length > 0 ||
              Object.values(localRatings).some((arr) => arr.length > 0) ||
              Boolean(
                property?.modules_data?.cycling_infrastructure &&
                (property.modules_data.cycling_infrastructure.trackLengthMeters ||
                  property.modules_data.cycling_infrastructure.dedicatedSeparatedTrack ||
                  property.modules_data.cycling_infrastructure.bicycleParkingBays)
              )) ? (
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
                {liveabilityPoints.map((pt: any, idx: number) => (
                  <article key={pt.id || `liv-${idx}`} className="meter-card">
                    <h3>{pt.name}</h3>
                    <p className="verdict capitalize">{pt.category || 'Liveability'}</p>
                    <p className="rating">
                      {pt.route_unavailable || pt.road_distance_km == null
                        ? 'Nearby'
                        : `${pt.road_distance_km} km · ${pt.walking_minutes ?? '—'} min walk`}
                    </p>
                    <p className="source">{pt.note || pt.source || 'Builder entered'}</p>
                  </article>
                ))}
                {property?.modules_data?.cycling_infrastructure &&
                  (property.modules_data.cycling_infrastructure.trackLengthMeters ||
                    property.modules_data.cycling_infrastructure.dedicatedSeparatedTrack ||
                    property.modules_data.cycling_infrastructure.bicycleParkingBays) && (
                  <article className="meter-card">
                    <h3>Cycling &amp; Walkability</h3>
                    <p className="verdict">
                      {property.modules_data.cycling_infrastructure.dedicatedSeparatedTrack ? 'Dedicated track' : 'On-site infrastructure'}
                    </p>
                    <p className="rating">
                      {property.modules_data.cycling_infrastructure.trackLengthMeters
                        ? `${property.modules_data.cycling_infrastructure.trackLengthMeters} m track`
                        : `${property.modules_data.cycling_infrastructure.bicycleParkingBays || '—'} cycle bays`}
                    </p>
                    <p className="source">
                      {property.modules_data.cycling_infrastructure.surfaceType || 'Builder entered'}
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
                {SURROUNDINGS_RATE_ITEMS.map((item) => {
                  const summary = getLocalRatingSummary(item.id);
                  if (!summary) return null;
                  const rounded = Math.round(summary.avg);
                  const scoreWord = SURROUNDINGS_SCORE_OPTIONS.find((o) => o.value === rounded)?.label || 'Rated';
                  return (
                    <article key={`local-rating-${item.id}`} className="meter-card" data-testid={`local-rating-card-${item.id}`}>
                      <h3>{item.label}</h3>
                      <p className="verdict">{scoreWord}</p>
                      <div className="meter" aria-hidden="true">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <span key={n} className={n <= rounded ? 'filled' : ''} />
                        ))}
                      </div>
                      <p className="rating">
                        {summary.avg} / 5 · {summary.count} {summary.count === 1 ? 'rating' : 'ratings'}
                      </p>
                      <p className="source">
                        Saved on this device · {summary.latest.role}
                        {summary.latest.tags?.length > 0 ? ` · ${summary.latest.tags.join(', ')}` : ''}
                      </p>
                      {summary.latest.comment && (
                        <p className="text-[11px] text-[#333333] mt-1 line-clamp-2">&ldquo;{summary.latest.comment}&rdquo;</p>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                Liveability ratings, noise, and air quality telemetry: <strong>Not provided</strong> for this property yet.
              </div>
            )}

            {Object.values(localRatings).some((arr) => arr.some((e) => e.tags.length > 0 || e.comment)) && (
              <div className="mt-4 p-4 rounded-xl border border-[#e5e5e5] bg-[#fcfcfc]" data-testid="surroundings-general-feedback">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#5c5c5c] mb-2">
                  General feedback (saved on this device)
                </h3>
                <div className="space-y-2">
                  {SURROUNDINGS_RATE_ITEMS.flatMap((item) =>
                    (localRatings[item.id] || [])
                      .filter((entry) => entry.tags.length > 0 || entry.comment)
                      .map((entry, idx) => (
                        <div key={`${item.id}-${idx}`} className="text-xs text-[#111111] flex flex-wrap items-baseline gap-2">
                          <span className="font-semibold">{item.label}</span>
                          <span className="text-[#5c5c5c]">({entry.role} · {entry.score}/5)</span>
                          {entry.tags.length > 0 && (
                            <span className="text-[#333333]">{entry.tags.join(' · ')}</span>
                          )}
                          {entry.comment && (
                            <span className="text-[#5c5c5c] italic">&ldquo;{entry.comment}&rdquo;</span>
                          )}
                        </div>
                      ))
                  )}
                </div>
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
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
              <div className="space-y-1">
                <h2 className="text-2xl font-heading font-bold text-[#111111]">My Commute</h2>
                <p className="text-xs text-[#5c5c5c]">
                  Select a builder-listed destination or click <strong>+</strong> to search any place and view fastest &amp; shortest road routes on the map.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddCommute((v) => !v)}
                data-testid="add-commute-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#10261a] text-white text-xs font-semibold hover:bg-[#1e6b3a] cursor-pointer self-start sm:self-auto"
              >
                <Plus size={14} />
                <span>Add commute</span>
              </button>
            </div>

            {showAddCommute && (
              <div className="mb-4 p-4 rounded-xl bg-white border border-slate-200 shadow-xs space-y-2 relative" data-testid="add-commute-search-box">
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={commuteSearchQuery}
                    onChange={(e) => setCommuteSearchQuery(e.target.value)}
                    placeholder="Search any workplace, school, metro, or landmark..."
                    aria-label="Search commute destination"
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                  />
                </div>
                {commuteSearching && (
                  <p className="text-[11px] text-slate-500">Searching map suggestions...</p>
                )}
                {commuteSuggestions.length > 0 && (
                  <ul
                    className="divide-y divide-slate-100 border border-slate-200 rounded-lg bg-white max-h-48 overflow-y-auto"
                    data-testid="commute-search-suggestions"
                  >
                    {commuteSuggestions.map((sugg: any, idx: number) => (
                      <li key={sugg.place_id || sugg.osm_id || idx}>
                        <button
                          type="button"
                          onClick={() => handlePickCommuteSuggestion(sugg)}
                          className="w-full text-left px-3 py-2 text-xs hover:bg-emerald-50 flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="font-medium text-slate-900 truncate">
                            {sugg.display_name || sugg.name}
                          </span>
                          <span className="text-[10px] text-emerald-700 font-semibold shrink-0">
                            {sugg.distance_km != null ? `~${sugg.distance_km} km · ` : ''}Select →
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5 my-4">
              {commutePlacesList.map((dest: any, idx: number) => {
                const isSelected = selectedCommuteDest?.name === dest.name;
                return (
                <div
                  key={dest.id || dest.name || idx}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectCommuteDestination(dest)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectCommuteDestination(dest);
                    }
                  }}
                  className={`text-left bg-white border rounded-xl p-3.5 flex flex-col justify-between shadow-xs transition-all min-h-[155px] cursor-pointer ${
                    isSelected
                      ? 'border-blue-600 ring-2 ring-blue-100'
                      : 'border-slate-200 hover:border-teal-500/60 hover:shadow-sm'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-2">
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                        {dest.frequency || dest.category || 'Commute'}
                      </span>
                      <div className="flex items-center gap-1">
                        {isSelected && (
                          <span className="text-[10px] font-semibold text-blue-700">Selected</span>
                        )}
                        {dest.source === 'custom' && dest.id && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveCustomCommute(dest.id, dest.name);
                            }}
                            aria-label={`Remove ${dest.name}`}
                            title={`Remove ${dest.name}`}
                            className="p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            <X size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                    <h3 className="font-bold text-sm text-slate-900 leading-snug line-clamp-2 min-h-[2.5rem]" title={dest.name}>
                      {dest.name}
                    </h3>
                    <p className="text-xs text-slate-500 line-clamp-1 mt-1">
                      {dest.subtitle || dest.corridor || ''}
                    </p>
                  </div>
                  <div className="flex items-end justify-between pt-2.5 border-t border-slate-100 mt-2 w-full">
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
                </div>
                );
              })}
            </div>

            {/* Interactive Commute Map Viewer (Fastest + Shortest Routes) */}
            <div className="mt-4 space-y-3" data-testid="commute-map-viewer">
              {loadingCommuteRoute && (
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900">
                  Calculating road routes to <strong>{selectedCommuteDest?.name}</strong>...
                </div>
              )}
              {commuteRouteError && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  {commuteRouteError}
                </div>
              )}
              {selectedCommuteRoute && !loadingCommuteRoute && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" data-testid="commute-route-metrics">
                  <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 block">Fastest / Actual Road Route</span>
                    <strong className="text-sm text-slate-900">
                      {selectedCommuteRoute.road_distance_km} km · ~{selectedCommuteRoute.estimated_duration_mins} min
                    </strong>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">Alternative / Shortest Route</span>
                    <strong className="text-sm text-slate-900">
                      {selectedCommuteRoute.nearest_road_distance_km != null
                        ? `${selectedCommuteRoute.nearest_road_distance_km} km · ~${selectedCommuteRoute.nearest_duration_mins} min`
                        : 'Single primary corridor available'}
                    </strong>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 block">Approx. Straight-Line Distance</span>
                    <strong className="text-sm text-slate-900">
                      {selectedCommuteRoute.straight_line_distance_km} km
                    </strong>
                  </div>
                </div>
              )}
              <div className="rounded-xl overflow-hidden border border-[#e5e7eb] bg-white">
                <PropertyMap
                  latitude={Number(property?.latitude || 0)}
                  longitude={Number(property?.longitude || 0)}
                  propertyName={projectName}
                  pois={commutePlacesList
                    .filter((d: any) => Number.isFinite(Number(d.lat ?? d.latitude)) && Number.isFinite(Number(d.lon ?? d.longitude)))
                    .map((d: any, idx: number) => ({
                      id: d.id || `commute-poi-${idx}`,
                      name: d.name,
                      category: 'commute',
                      latitude: Number(d.lat ?? d.latitude),
                      longitude: Number(d.lon ?? d.longitude),
                      distance_km: d.distance_km ?? d.distance ?? undefined,
                      type: d.category || 'Commute',
                    }))}
                  routeGeometry={selectedCommuteRoute?.route_geometry}
                  secondaryRouteGeometry={selectedCommuteRoute?.nearest_route_geometry}
                  primaryRouteLabel={
                    selectedCommuteRoute?.road_distance_km != null
                      ? `Fastest route (${selectedCommuteRoute.road_distance_km} km · ~${selectedCommuteRoute.estimated_duration_mins} min)`
                      : 'Fastest / Primary route'
                  }
                  secondaryRouteLabel={
                    selectedCommuteRoute?.nearest_road_distance_km != null
                      ? `Alternative / Shortest (${selectedCommuteRoute.nearest_road_distance_km} km · ~${selectedCommuteRoute.nearest_duration_mins} min)`
                      : 'Alternative / Shortest route'
                  }
                  destinationName={selectedCommuteDest?.name}
                  showControls={false}
                  height="320px"
                />
              </div>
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
              commutePlaces={commutePlacesList}
              selectedCommuteName={selectedCommuteDest?.name}
              selectedRouteSummary={
                selectedCommuteRoute && selectedCommuteDest
                  ? {
                      name: selectedCommuteDest.name,
                      road_distance_km: selectedCommuteRoute.road_distance_km,
                      estimated_duration_mins: selectedCommuteRoute.estimated_duration_mins,
                      nearest_road_distance_km: selectedCommuteRoute.nearest_road_distance_km,
                      nearest_duration_mins: selectedCommuteRoute.nearest_duration_mins,
                      straight_line_distance_km: selectedCommuteRoute.straight_line_distance_km,
                    }
                  : null
              }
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
                {masterPlanUrl ? (
                  <AuthorizedImage
                    src={masterPlanUrl}
                    alt="Site master plan"
                  />
                ) : (
                  <div className="p-8 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-300 h-full min-h-[260px] flex items-center justify-center">
                    No master plan uploaded yet
                  </div>
                )}
                {masterPlanUrl && (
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

              {masterSidePhotos.length > 0 && (
                <div className="plan-renders">
                  {masterSidePhotos.map((item: any, idx: number) => {
                    const imgSrc = typeof item === 'string' ? item : (item?.thumb_url || item?.url || '');
                    const imgAlt = typeof item === 'string' ? 'Project photo' : (item?.alt || item?.caption || 'Project photo');
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setGalleryModalOpen(true)}
                        aria-label={`View ${imgAlt}`}
                      >
                        <AuthorizedImage src={imgSrc} alt={imgAlt} />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Brochure / Catalogue & Uploaded Documents */}
            {(property?.brochure_url || (Array.isArray(property?.documents) && property.documents.length > 0)) && (
              <div className="mt-6 p-4 rounded-xl border border-[#e5e5e5] bg-[#fcfcfc] flex flex-wrap items-center justify-between gap-3" data-testid="property-documents-section">
                <div>
                  <h3 className="text-sm font-bold text-[#111111]">Brochure &amp; Project Documents</h3>
                  <p className="text-xs text-[#5c5c5c]">Uploaded catalogue, RERA, and supporting documents</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {property?.brochure_url && (
                    <button
                      type="button"
                      onClick={async () => {
                        const url = String(property.brochure_url);
                        if (url.startsWith('/api/uploads/') || url.startsWith('/uploads/')) {
                          try {
                            const res = await api.get(url, { baseURL: '', responseType: 'blob' });
                            const blobUrl = URL.createObjectURL(res.data);
                            window.open(blobUrl, '_blank', 'noopener,noreferrer');
                            return;
                          } catch {
                            /* fallback to direct open */
                          }
                        }
                        window.open(url, '_blank', 'noopener,noreferrer');
                      }}
                      className="px-3 py-1.5 rounded-md bg-[#10261a] text-white text-xs font-semibold hover:bg-[#1e6b3a] cursor-pointer"
                    >
                      Open Brochure / Catalogue
                    </button>
                  )}
                  {(Array.isArray(property?.documents) ? property.documents : []).map((doc: any, i: number) => {
                    const docUrl = typeof doc === 'string' ? doc : doc?.url;
                    const docLabel = typeof doc === 'string' ? `Document ${i + 1}` : (doc?.filename || doc?.name || `Document ${i + 1}`);
                    if (!docUrl || docUrl === property?.brochure_url) return null;
                    return (
                      <button
                        key={`${docUrl}-${i}`}
                        type="button"
                        onClick={async () => {
                          if (docUrl.startsWith('/api/uploads/') || docUrl.startsWith('/uploads/')) {
                            try {
                              const res = await api.get(docUrl, { baseURL: '', responseType: 'blob' });
                              const blobUrl = URL.createObjectURL(res.data);
                              window.open(blobUrl, '_blank', 'noopener,noreferrer');
                              return;
                            } catch {
                              /* fallback to direct open */
                            }
                          }
                          window.open(docUrl, '_blank', 'noopener,noreferrer');
                        }}
                        className="px-3 py-1.5 rounded-md border border-[#ddd] bg-white text-xs font-semibold text-[#111111] hover:bg-slate-50 cursor-pointer"
                      >
                        {docLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Highlights from real builder data */}
            {(projectTowers !== 'Not provided' || projectAcres !== 'Not provided' || property?.modules_data?.outdoor_amenities?.centralGreenArea || property?.modules_data?.safety?.mannedSecurity24x7) && (
              <div className="master-points">
                <article>
                  <span className="asset-icon inline-flex items-center justify-center w-10 h-10 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs" aria-hidden="true">01</span>
                  <h3>Site scale</h3>
                  <p>
                    {projectTowers !== 'Not provided' ? `${projectTowers} tower(s)` : 'Residential layout'}
                    {projectAcres !== 'Not provided' ? ` across ${projectAcres} acres.` : '.'}
                  </p>
                </article>
                {property?.modules_data?.outdoor_amenities?.centralGreenArea && (
                  <article>
                    <span className="asset-icon inline-flex items-center justify-center w-10 h-10 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs" aria-hidden="true">02</span>
                    <h3>Open &amp; green spaces</h3>
                    <p>{property.modules_data.outdoor_amenities.centralGreenArea}</p>
                  </article>
                )}
                {property?.modules_data?.safety?.mannedSecurity24x7 && (
                  <article>
                    <span className="asset-icon inline-flex items-center justify-center w-10 h-10 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs" aria-hidden="true">03</span>
                    <h3>Controlled access</h3>
                    <p>24x7 manned security{property.modules_data.safety.accessControl ? ` · ${property.modules_data.safety.accessControl}` : ''}.</p>
                  </article>
                )}
              </div>
            )}

            {/* Open Space & Master Plan Area Breakdown */}
            {(property?.modules_data?.open_space?.landscapedGreenArea ||
              property?.modules_data?.open_space?.aboutGreenArea ||
              property?.modules_data?.master_plan_areas?.totalBuiltUpArea ||
              property?.modules_data?.master_plan_areas?.totalSetbackArea ||
              property?.modules_data?.master_plan_areas?.drivewaysArea) && (
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {property?.modules_data?.open_space?.landscapedGreenArea && (
                  <div className="p-3.5 rounded-xl border border-[#e5e5e5] bg-white">
                    <p className="text-[11px] font-semibold text-[#666]">Landscaped Green Area</p>
                    <p className="text-sm font-bold text-[#111] mt-0.5">{property.modules_data.open_space.landscapedGreenArea}</p>
                    {property.modules_data.open_space.aboutGreenArea && (
                      <p className="text-xs text-[#555] mt-1">{property.modules_data.open_space.aboutGreenArea}</p>
                    )}
                  </div>
                )}
                {property?.modules_data?.master_plan_areas?.totalBuiltUpArea && (
                  <div className="p-3.5 rounded-xl border border-[#e5e5e5] bg-white">
                    <p className="text-[11px] font-semibold text-[#666]">Total Built-up Area</p>
                    <p className="text-sm font-bold text-[#111] mt-0.5">{property.modules_data.master_plan_areas.totalBuiltUpArea} sq ft</p>
                  </div>
                )}
                {property?.modules_data?.master_plan_areas?.totalSetbackArea && (
                  <div className="p-3.5 rounded-xl border border-[#e5e5e5] bg-white">
                    <p className="text-[11px] font-semibold text-[#666]">Total Setback Area</p>
                    <p className="text-sm font-bold text-[#111] mt-0.5">{property.modules_data.master_plan_areas.totalSetbackArea} sq ft</p>
                  </div>
                )}
                {property?.modules_data?.master_plan_areas?.drivewaysArea && (
                  <div className="p-3.5 rounded-xl border border-[#e5e5e5] bg-white">
                    <p className="text-[11px] font-semibold text-[#666]">Driveways &amp; Internal Roads</p>
                    <p className="text-sm font-bold text-[#111] mt-0.5">{property.modules_data.master_plan_areas.drivewaysArea} sq ft</p>
                  </div>
                )}
              </div>
            )}

            {/* Project Phases */}
            {Array.isArray(property?.modules_data?.phases) && property.modules_data.phases.length > 0 && (
              <div className="mt-6">
                <h3 className="text-sm font-bold text-[#111111] mb-2">Project Phases</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {property.modules_data.phases.map((ph: any, idx: number) => (
                    <div key={idx} className="p-3.5 rounded-xl border border-[#e5e5e5] bg-white text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#111111]">{ph.name || `Phase ${idx + 1}`}</span>
                        {ph.status && (
                          <span className="px-2 py-0.5 rounded-full bg-[#eaf6ee] text-[#10261a] font-semibold text-[11px]">
                            {ph.status}
                          </span>
                        )}
                      </div>
                      {ph.reraNo && <p className="text-[#5c5c5c]">RERA: {ph.reraNo}</p>}
                      <div className="flex flex-wrap gap-3 text-[#5c5c5c]">
                        {ph.launchDate && <span>Launch: {ph.launchDate}</span>}
                        {ph.possessionDate && <span>Possession: {ph.possessionDate}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Admin-configured Buyer-Visible Dynamic Fields */}
            {Array.isArray((property as any)?.dynamic_fields_display) && (property as any).dynamic_fields_display.length > 0 && (
              <div className="mt-6" data-testid="buyer-dynamic-fields">
                <h3 className="text-sm font-bold text-[#111111] mb-2">Additional Specifications</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {((property as any).dynamic_fields_display as Array<any>).map((df) => (
                    <div key={df.field_key} className="p-3.5 rounded-xl border border-[#e5e5e5] bg-white text-xs">
                      <p className="text-[11px] font-semibold text-[#666]">
                        {df.section_title} · {df.label}
                      </p>
                      <p className="text-sm font-bold text-[#111] mt-0.5">{String(df.display_value ?? df.value)}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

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
              {(Array.isArray(property?.modules_data?.towers) ? property.modules_data.towers : []).map((t: any, idx: number) => {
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
                        <AuthorizedImage src={property.site_plan_url} alt={`Location of ${towerLabel}`} />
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
                <span className="offer-tag">
                  {property.modules_data.offers[0].title}
                  {property.modules_data.offers[0].valid_till ? ` (Valid till ${property.modules_data.offers[0].valid_till})` : ''}
                </span>
              )}
            </div>
            {property?.modules_data?.offers?.[0]?.description && (
              <p className="mt-2 text-xs text-[#10261a] bg-[#eaf6ee] border border-[#bfddc9] rounded-lg px-3 py-2">
                {property.modules_data.offers[0].description}
              </p>
            )}
            {(() => {
              const pb = property?.modules_data?.pricing_breakdown;
              if (!pb || typeof pb !== 'object') return null;
              const rows: Array<{ label: string; value: string }> = [];
              if (pb.pricing_basis) rows.push({ label: 'Pricing Basis', value: String(pb.pricing_basis) });
              if (pb.floor_rise) rows.push({ label: 'Floor Rise Premium', value: `₹${Number(pb.floor_rise).toLocaleString()} / sq ft` });
              if (pb.facing_premium_price) rows.push({ label: `Facing Premium (${pb.facing_premium_dir || 'Preferred'})`, value: `₹${Number(pb.facing_premium_price).toLocaleString()} / sq ft` });
              if (pb.view_premium_price) rows.push({ label: `View Premium (${pb.view_premium_type || 'Special'})`, value: `₹${Number(pb.view_premium_price).toLocaleString()} / sq ft` });
              if (pb.car_parking_price) rows.push({ label: `Car Parking (${pb.car_parking_type || 'Standard'})`, value: `₹${Number(pb.car_parking_price).toLocaleString()}` });
              if (pb.corpus_fund_amount) rows.push({ label: 'Corpus Fund', value: `₹${Number(pb.corpus_fund_amount).toLocaleString()} (${pb.corpus_fund_basis === 'lumpsum' ? 'Lump sum' : 'Per sq ft'})` });
              if (pb.maintenance_deposit) rows.push({ label: 'Maintenance Deposit', value: String(pb.maintenance_deposit) });
              if (pb.fsi_used) rows.push({ label: 'FSI / FAR Used', value: String(pb.fsi_used) });
              if (rows.length === 0) return null;
              return (
                <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  {rows.map((r) => (
                    <div key={r.label} className="p-2.5 rounded-lg border border-[#e5e5e5] bg-white">
                      <p className="text-[11px] text-[#666]">{r.label}</p>
                      <p className="text-xs font-bold text-[#111] mt-0.5">{r.value}</p>
                    </div>
                  ))}
                </div>
              );
            })()}

            {/* Configuration Filter Pills */}
            {unitBhkOptions.length > 0 && (
              <div className="pills unit-filters my-6">
                <button
                  type="button"
                  className={`pill ${selectedUnitBhk === 'all' ? 'is-selected' : ''}`}
                  onClick={() => setSelectedUnitBhk('all')}
                >
                  All units
                </button>
                {unitBhkOptions.map((bhk) => (
                  <button
                    key={bhk}
                    type="button"
                    className={`pill ${selectedUnitBhk === bhk ? 'is-selected' : ''}`}
                    onClick={() => setSelectedUnitBhk(bhk)}
                  >
                    {bhk}
                  </button>
                ))}
              </div>
            )}

            {/* Unit Cards Grid */}
            <div className="unit-grid">
              {filteredUnits.map((u) => (
                <article key={u.id} className="unit-card">
                  <div className="unit-image">
                    {u.image ? (
                      <button
                        type="button"
                        className="plan-open w-full"
                        aria-label={`Open ${u.bhk} ${u.facing} facing floor plan`}
                        onClick={() => setFloorModalUnit(u)}
                      >
                        <AuthorizedImage src={u.image} alt={`${u.bhk} ${u.facing} facing floor plan`} />
                      </button>
                    ) : (
                      <div className="w-full h-44 bg-slate-50 border-b border-slate-200 flex items-center justify-center text-xs text-slate-400">
                        Floor plan not uploaded
                      </div>
                    )}
                  </div>
                  <div className="unit-info">
                    <p>{u.bhk} · {u.facing} facing</p>
                    <h3>{u.size ? `${Number(u.size).toLocaleString()} sq ft · ` : ''}{u.price}</h3>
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
            {!isBuilderViewer && (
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
            )}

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
            <div className="mb-6">
              <h2 className="text-3xl font-heading font-bold text-[#111111]">Facilities</h2>
              <p className="text-xs text-[#5c5c5c] mt-1">
                Everyday amenities, sustainability systems, and security inside the community.
              </p>
              <div className="pills mt-4" aria-label="Facilities subsections">
                <button type="button" className="pill" onClick={() => scrollToSection('amenities')}>
                  Amenities
                </button>
                <button type="button" className="pill" onClick={() => scrollToSection('sustainability')}>
                  Sustainability
                </button>
                <button type="button" className="pill" onClick={() => scrollToSection('safety')}>
                  Safety &amp; security
                </button>
              </div>
            </div>
            <div className="space-y-1 mb-6">
              <h3 className="text-xl font-heading font-bold text-[#111111]">Amenities</h3>
              <p className="text-xs text-[#5c5c5c]">
                Everything you can use every day without stepping outside the gates.
              </p>
            </div>

            {/* Clubhouse Banner */}
            {(property?.modules_data?.outdoor_amenities?.clubhouseSqFt ||
              (property?.modules_data?.media_slots?.amenity_images || []).length > 0) && (
              <div className="info-banner clubhouse-banner">
                <div>
                  <h3>
                    {property?.modules_data?.outdoor_amenities?.clubhouseSqFt
                      ? `Clubhouse · ${Number(property.modules_data.outdoor_amenities.clubhouseSqFt).toLocaleString()} sq ft`
                      : 'Clubhouse & Amenity Photos'}
                  </h3>
                  <p>
                    {property?.modules_data?.outdoor_amenities?.notes || 'Indoor and outdoor lifestyle spaces configured by the builder.'}
                  </p>
                </div>
                <button
                  type="button"
                  className="button button--secondary button--compact"
                  onClick={() => setGalleryModalOpen(true)}
                >
                  View gallery
                </button>
              </div>
            )}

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
            {filteredAmenities.length > 0 ? (
              <div className="features-grid">
                {filteredAmenities.map((item) => (
                  <div key={item.name} className="feature-row amenity-row">
                    <span className="asset-icon inline-flex items-center justify-center w-10 h-10 rounded-full bg-[#f7f7f8] border border-[#e5e7eb] text-[#111111]" aria-hidden="true">
                      {item.type === 'Outdoor' ? <Trees size={16} /> : <Sparkles size={16} />}
                    </span>
                    <div className="feature-copy">
                      <span className="small-tag">{item.type}</span>
                      <h3>{item.name}</h3>
                      <p>{item.location || 'Available'}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                No amenities provided for this filter yet.
              </div>
            )}

            {rawAmenities.length > 8 && (
              <div className="view-all mt-4">
                <button
                  type="button"
                  className="button button--secondary button--compact"
                  onClick={() => setViewAllAmenities(!viewAllAmenities)}
                >
                  {viewAllAmenities ? 'Show fewer amenities' : `View all ${rawAmenities.length} amenities`}
                </button>
              </div>
            )}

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
              {sustainabilityFeatures.filter((f: any) => !f.unavailable).length} of {sustainabilityFeatures.length} features
            </p>

            {/* Features Grid */}
            <div className="features-grid">
              {sustainabilityFeatures.map((item: any) => (
                <div
                  key={item.name}
                  className={`feature-row ${item.unavailable ? 'is-unavailable' : ''}`}
                >
                  <span className={`asset-icon inline-flex items-center justify-center w-10 h-10 rounded-full border ${item.unavailable ? 'border-dashed border-[#d4d4d8] bg-white text-[#9ca3af]' : 'border-[#e5e7eb] bg-[#f7f7f8] text-[#111111]'}`} aria-hidden="true">
                    <Sparkles size={16} />
                  </span>
                  <div className="feature-copy">
                    <h3>{item.name}</h3>
                    <p>
                      <span>{item.unavailable ? '−' : '✓'}</span>{' '}
                      {item.unavailable ? 'Not in this project' : (item.detail || 'Available')}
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
                    : (property?.modules_data?.safety?.fireNocStatus || 'Not provided by the builder.')}
                </p>
              </div>
            </div>

            <p className="feature-count my-4">
              {safetyFeatures.filter((f: any) => !f.unavailable).length} of {safetyFeatures.length} features
            </p>

            {/* Features Grid */}
            <div className="features-grid">
              {safetyFeatures.map((item: any) => (
                <div
                  key={item.name}
                  className={`feature-row ${item.unavailable ? 'is-unavailable' : ''}`}
                >
                  <span className={`asset-icon inline-flex items-center justify-center w-10 h-10 rounded-full border ${item.unavailable ? 'border-dashed border-[#d4d4d8] bg-white text-[#9ca3af]' : 'border-[#e5e7eb] bg-[#f7f7f8] text-[#111111]'}`} aria-hidden="true">
                    <ShieldCheck size={16} />
                  </span>
                  <div className="feature-copy">
                    <h3>{item.name}</h3>
                    <p>
                      <span>{item.unavailable ? '−' : '✓'}</span>{' '}
                      {item.unavailable ? 'Not in this project' : (item.detail || 'Available')}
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

          {/* ======================================================== */}
          {/* SECTION 10: DEVELOPERS                                   */}
          {/* ======================================================== */}
          <section id="developers" className="pt-8 border-t border-[#e5e7eb]">
            <div className="mb-5">
              <h2 className="text-2xl font-heading font-bold text-[#111111]">Developers</h2>
              <p className="text-xs text-[#5c5c5c]">Developer and project overview from verified listing details.</p>
            </div>
            <div className="p-6 rounded-xl border border-[#e5e7eb] bg-white space-y-5">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-[#f7f7f8] border border-[#e5e7eb] flex items-center justify-center font-heading font-bold text-sm text-[#111111] shrink-0">
                  {(property?.seller_name || 'DV').slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-[#111111]">{property?.seller_name || 'Developer'}</h3>
                  <p className="text-xs text-[#5c5c5c]">Developer of this project</p>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-[#eeeeee] text-xs">
                <div>
                  <p className="text-[#6b7280]">Project location</p>
                  <p className="font-semibold text-[#111111] mt-0.5">{property?.locality || '—'}, {property?.city || ''}</p>
                </div>
                <div>
                  <p className="text-[#6b7280]">Project status</p>
                  <p className="font-semibold text-[#111111] mt-0.5">{projectStatus}</p>
                </div>
                <div>
                  <p className="text-[#6b7280]">Configurations</p>
                  <p className="font-semibold text-[#111111] mt-0.5">{unitBhkOptions.length > 0 ? unitBhkOptions.join(', ') : 'Not provided'}</p>
                </div>
                <div>
                  <p className="text-[#6b7280]">Homes</p>
                  <p className="font-semibold text-[#111111] mt-0.5">{projectUnits}</p>
                </div>
              </div>
              {!isBuilderViewer && (
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setContactModalOpen(true)}
                    className="px-4 py-2 rounded-md bg-[#111111] text-white text-xs font-semibold hover:bg-[#27272a] cursor-pointer"
                  >
                    Talk to the developer
                  </button>
                </div>
              )}
            </div>
          </section>

        </div>

        {/* ======================================================== */}
        {/* RIGHT COLUMN: STICKY PROJECT CARD & SYSTEM B TRIGGER     */}
        {/* ======================================================== */}
        <aside className="sidebar">
          <article className="project-card overflow-hidden rounded-xl border border-[#e5e7eb] bg-white">
            <div className="h-36 w-full bg-[#f7f7f8] overflow-hidden">
              <AuthorizedImage
                src={heroPhoto}
                alt="Project preview"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="project-card-content p-4 space-y-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-lg bg-[#f7f7f8] border border-[#e5e7eb] flex items-center justify-center font-bold text-xs text-[#111111] shrink-0">
                  {(property?.seller_name || 'DV').slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-[#111111] block truncate">by {property?.seller_name || 'Developer'}</span>
                  <p className="text-[11px] text-[#6b7280]">Direct developer actions</p>
                </div>
              </div>
              <div className="pt-1 space-y-2">
                {!isBuilderViewer && (
                  <>
                    <button
                      type="button"
                      className="w-full py-2.5 px-3 rounded-md bg-[#111111] hover:bg-[#27272a] text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      onClick={() => setContactModalOpen(true)}
                    >
                      <PhoneCall size={14} />
                      <span>Talk to the developer</span>
                    </button>

                    <button
                      type="button"
                      className="w-full py-2.5 px-3 rounded-md border border-[#d4d4d8] bg-white hover:bg-[#f7f7f8] text-[#111111] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                      onClick={handleToggleSave}
                      disabled={saveBusy}
                    >
                      <Bookmark size={14} fill={isSaved ? 'currentColor' : 'none'} />
                      <span>{isSaved ? 'Project saved' : 'Save project'}</span>
                    </button>
                  </>
                )}
                {isBuilderViewer && user?.id != null && property?.seller_id === user.id && (
                  <Link
                    to={`/builder/properties/${property.id}/edit`}
                    className="button button--secondary w-full text-center block"
                  >
                    <span>Edit Listing</span>
                  </Link>
                )}

                <button
                  type="button"
                  className="w-full py-2.5 px-3 rounded-md bg-[#f7f7f8] text-[#111111] font-semibold text-xs border border-[#e5e7eb] hover:bg-[#eeeeee] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  onClick={() => setAiAssistantOpen(true)}
                >
                  <Bot size={14} />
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
          className="px-5 py-3 rounded-full bg-[#111111] hover:bg-[#27272a] text-white text-xs font-semibold shadow-lg border border-white/15 flex items-center gap-2.5 transition-all hover:scale-105 cursor-pointer"
        >
          <span className="w-5 h-5 rounded-full bg-white text-[#111111] flex items-center justify-center font-bold text-[10px]">
            AI
          </span>
          <span>Ask Property Intelligence Agent</span>
        </button>
      </div>

      {/* ======================================================== */}
      {/* MODAL 1: FLOOR PLAN VIEWER (dialog--floor)               */}
      {/* ======================================================== */}
      {floorModalUnit && (
        <div className="fixed inset-0 z-[2000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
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
              <AuthorizedImage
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
                <dd className="text-sm font-bold text-[#1e6b3a]">
                  {(() => {
                    const sba = Number(floorModalUnit.size);
                    const carpet = Number(floorModalUnit.facts?.[0]);
                    if (sba > 0 && carpet > 0 && carpet <= sba) {
                      return `${((carpet / sba) * 100).toFixed(1)}%`;
                    }
                    return 'Not provided';
                  })()}
                </dd>
              </div>
              <div className="p-3 bg-[#f7f7f7] rounded-lg">
                <dt className="text-[10px] text-[#767676] uppercase font-mono">Starting price</dt>
                <dd className="text-sm font-bold text-[#111]">{floorModalUnit.price}</dd>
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
        <div className="fixed inset-0 z-[2000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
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
              {resolvedPhotos.length > 0 ? (
                resolvedPhotos.map((img, i) => (
                  <div key={`${img.url}-${i}`} className="rounded-xl overflow-hidden border border-[#dedede] bg-slate-50">
                    <AuthorizedImage src={img.medium_url || img.url} alt={img.caption || 'Project photo'} className="w-full h-48 object-cover" />
                    <p className="p-3 text-xs font-semibold text-[#111111]">{img.caption || 'Project photo'}</p>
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
        <div className="fixed inset-0 z-[2000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-5xl w-full p-6 shadow-2xl space-y-4 max-h-[95vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#eee]">
              <div>
                <h2 className="text-xl font-heading font-bold text-[#111111]">Full Master Plan</h2>
                <p className="text-xs text-[#5c5c5c]">
                  {projectAcres !== 'Not provided' ? `${projectAcres} Acres` : 'Site layout'}
                  {projectTowers !== 'Not provided' ? ` · ${projectTowers} Tower(s)` : ''}
                </p>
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
              {masterPlanUrl ? (
                <AuthorizedImage
                  src={masterPlanUrl}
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
      {contactModalOpen && !isBuilderViewer && (
        <div className="fixed inset-0 z-[2000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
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
              onSubmit={async (e) => {
                e.preventDefault();
                if (!isAuthenticated) {
                  setContactModalOpen(false);
                  navigate('/customer/login');
                  return;
                }
                setContactError(null);
                setContactSuccess(null);
                const rawPhone = contactPhone.trim().replace(/[\s\-()]/g, '');
                const normalizedPhone = rawPhone.startsWith('+91') ? rawPhone.slice(3) : rawPhone;
                if (!/^\d{10}$/.test(normalizedPhone) && !/^\+\d{10,15}$/.test(rawPhone)) {
                  setContactError('Please enter a valid 10-digit mobile number (or +country code format).');
                  return;
                }
                const trimmedMsg = contactMessage.trim();
                if (trimmedMsg.length < 10) {
                  setContactError('Please enter a message of at least 10 characters.');
                  return;
                }
                setContactSubmitting(true);
                try {
                  const fullName = contactName.trim() || user?.full_name || 'Buyer';
                  const msgPrefix = contactConfig ? `[Interested in: ${contactConfig}] ` : '';
                  const msgBody = trimmedMsg;
                  await enquiryApi.submitEnquiry({
                    property_id: propertyId,
                    buyer_name: fullName,
                    buyer_email: user?.email || '',
                    buyer_phone: contactPhone.trim(),
                    message: `${msgPrefix}${msgBody}`,
                  });
                  setContactSuccess('Enquiry sent to the builder.');
                  queryClient.invalidateQueries({ queryKey: ['buyer-enquiries'] });
                  window.setTimeout(() => {
                    setContactModalOpen(false);
                    setContactSuccess(null);
                  }, 1200);
                } catch (err: any) {
                  setContactError(err?.response?.data?.detail || 'Could not send enquiry. Please sign in and try again.');
                } finally {
                  setContactSubmitting(false);
                }
              }}
              className="space-y-3 text-xs"
            >
              {contactError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700">{contactError}</div>
              )}
              {contactSuccess && (
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700">{contactSuccess}</div>
              )}
              <div>
                <label className="font-semibold block mb-1">Your Full Name</label>
                <input
                  type="text"
                  value={contactName || user?.full_name || ''}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Enter your full name"
                  required
                  className="w-full p-2.5 rounded-lg border border-[#ddd] focus:outline-none focus:border-[#10261a]"
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Mobile Number</label>
                <input
                  type="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="Enter mobile number"
                  required
                  className="w-full p-2.5 rounded-lg border border-[#ddd] focus:outline-none focus:border-[#10261a]"
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Interested Configuration</label>
                <select
                  value={contactConfig}
                  onChange={(e) => setContactConfig(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-[#ddd] focus:outline-none focus:border-[#10261a] bg-white"
                >
                  {filteredUnits.length > 0 ? filteredUnits.map((u: any, idx: number) => (
                    <option key={idx} value={`${u.bhk} BHK (${u.size} sq ft)`}>{u.bhk} BHK ({u.size} sq ft) — {u.price}</option>
                  )) : (
                    <option value="General inquiry">General inquiry / All available units</option>
                  )}
                </select>
              </div>
              <div>
                <label className="font-semibold block mb-1">Message or Query</label>
                <textarea
                  rows={3}
                  placeholder="Ask for current floor rise offers, site visit or brochure..."
                  value={contactMessage}
                  onChange={(e) => setContactMessage(e.target.value)}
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
                <button type="submit" disabled={contactSubmitting} className="button button--primary disabled:opacity-60">
                  {contactSubmitting ? 'Sending...' : 'Submit Request'}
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
        <div className="fixed inset-0 z-[2000] bg-black/60 backdrop-blur-xs flex items-center justify-end">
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

            <div className="flex-1 overflow-hidden p-6 flex items-center justify-center">
              <div className="max-w-sm text-center space-y-3 p-6 rounded-xl border border-slate-200 bg-slate-50" data-testid="agent-coming-soon">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center mx-auto">
                  <Bot size={22} />
                </div>
                <h4 className="text-base font-bold text-slate-900">Agent Coming Soon</h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  The dashboard Property Intelligence Agent is currently on hold and will be available in an upcoming release. Section-level AI analysis remains active inside each property section.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {property && (
        <ReportMapConcernModal
          isOpen={mapConcernOpen}
          onClose={() => setMapConcernOpen(false)}
          properties={[property]}
          defaultPropertyId={property.id}
          defaultIssueKind="area_concern"
        />
      )}

      {/* ======================================================== */}
      {/* MODAL 6: RATE SURROUNDINGS (3-STEP FLOW)                 */}
      {/* ======================================================== */}
      {rateModalOpen && (
        <div
          className="fixed inset-0 z-[2000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Rate surroundings"
          data-testid="rate-surroundings-modal"
        >
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl p-6 relative">
            <div className="flex items-start justify-between gap-4 mb-3">
              <div className="flex-1">
                <p className="text-xs text-[#5c5c5c] mb-1.5">Step {rateStep} of 3</p>
                <div className="step-progress" aria-hidden="true">
                  <span className={rateStep >= 1 ? 'active' : ''} />
                  <span className={rateStep >= 2 ? 'active' : ''} />
                  <span className={rateStep >= 3 ? 'active' : ''} />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRateModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
                aria-label="Close rating modal"
              >
                <X size={20} />
              </button>
            </div>

            {rateStep === 1 && (
              <div>
                <h3 className="text-xl font-bold text-[#111111]">What would you like to rate?</h3>
                <p className="text-xs text-[#5c5c5c] mt-0.5 mb-4">Near {projectName}</p>

                <div className="space-y-2.5">
                  {SURROUNDINGS_RATE_ITEMS.map((item) => {
                    const summary = getLocalRatingSummary(item.id);
                    const selected = rateItemId === item.id;
                    return (
                      <label
                        key={item.id}
                        className={`flow-choice flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                          selected ? 'border-[#111111] bg-slate-50' : 'border-[#e5e5e5] hover:border-slate-400'
                        }`}
                      >
                        <input
                          type="radio"
                          name="surroundings-rate-item"
                          value={item.id}
                          checked={selected}
                          onChange={() => setRateItemId(item.id)}
                          className="w-4 h-4 accent-[#111111]"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#111111]">{item.label}</div>
                          <div className="text-xs text-[#5c5c5c]">
                            {item.subtitle} · {summary ? `now ${summary.avg} / 5` : 'no ratings yet'}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>

                <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2.5 text-xs text-[#5c5c5c]">
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-slate-400 text-[10px] font-bold shrink-0 mt-0.5">
                    i
                  </span>
                  <span>Noise and air quality come from live sensors, so they aren&apos;t rated here.</span>
                </div>

                <div className="mt-5 flex justify-end">
                  <button
                    type="button"
                    disabled={!rateItemId}
                    onClick={() => setRateStep(2)}
                    className="button button--primary disabled:opacity-40"
                  >
                    Continue
                  </button>
                </div>
              </div>
            )}

            {rateStep === 2 && (
              <div>
                <h3 className="text-xl font-bold text-[#111111]">
                  How is {SURROUNDINGS_RATE_ITEMS.find((i) => i.id === rateItemId)?.label.toLowerCase()}?
                </h3>
                <p className="text-xs text-[#5c5c5c] mt-0.5 mb-4">Near {projectName}</p>

                <div className="space-y-4">
                  <div>
                    <p className="text-xs font-semibold text-[#111111] mb-2">Your rating</p>
                    <div className="grid grid-cols-5 gap-2">
                      {SURROUNDINGS_SCORE_OPTIONS.map((opt) => {
                        const active = rateScore === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setRateScore(opt.value)}
                            className={`py-2.5 px-1 rounded-xl border text-center transition-colors ${
                              active
                                ? 'bg-[#111111] text-white border-[#111111]'
                                : 'bg-white text-[#111111] border-[#e5e5e5] hover:border-slate-400'
                            }`}
                          >
                            <div className="text-base font-bold leading-tight">{opt.value}</div>
                            <div className={`text-[11px] ${active ? 'text-white/80' : 'text-[#5c5c5c]'}`}>{opt.label}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-[#111111] mb-2">What stands out? (optional, pick any)</p>
                    <div className="flex flex-wrap gap-2">
                      {SURROUNDINGS_STANDOUT_TAGS.map((tag) => {
                        const active = rateTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => toggleRateTag(tag)}
                            className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                              active
                                ? 'bg-[#111111] text-white border-[#111111]'
                                : 'bg-white text-[#111111] border-[#e5e5e5] hover:border-slate-400'
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="surroundings-rate-comment" className="block text-xs font-semibold text-[#111111] mb-1.5">
                      Add a comment (optional)
                    </label>
                    <textarea
                      id="surroundings-rate-comment"
                      rows={3}
                      maxLength={280}
                      value={rateComment}
                      onChange={(e) => setRateComment(e.target.value)}
                      placeholder="What should future residents know?"
                      className="w-full rounded-xl border border-[#e5e5e5] px-3 py-2 text-xs text-[#111111] focus:outline-none focus:border-[#111111]"
                    />
                    <p className="text-[11px] text-[#5c5c5c] mt-1">{rateComment.length} / 280</p>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-[#111111] mb-2">You are a</p>
                    <div className="flex gap-2">
                      {(['Resident', 'Visitor'] as const).map((role) => (
                        <button
                          key={role}
                          type="button"
                          onClick={() => setRateRole(role)}
                          className={`px-4 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                            rateRole === role
                              ? 'bg-[#111111] text-white border-[#111111]'
                              : 'bg-white text-[#111111] border-[#e5e5e5] hover:border-slate-400'
                          }`}
                        >
                          {role}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setRateStep(1)}
                    className="button button--secondary"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={rateScore == null}
                    onClick={handleRateSubmit}
                    className="button button--primary disabled:opacity-40"
                  >
                    Submit rating
                  </button>
                </div>
              </div>
            )}

            {rateStep === 3 && (
              <div>
                <h3 className="text-xl font-bold text-[#111111]">Thanks for rating</h3>

                <div className="my-5 flex justify-center">
                  <div className="w-12 h-12 rounded-full bg-[#111111] text-white flex items-center justify-center">
                    <CheckCircle2 size={24} />
                  </div>
                </div>

                <p className="text-sm text-[#111111] mb-3">Your rating has been saved on this device.</p>

                <div className="p-4 rounded-xl border border-[#e5e5e5] bg-white space-y-1">
                  <p className="text-xs text-[#5c5c5c]">
                    {SURROUNDINGS_RATE_ITEMS.find((i) => i.id === rateItemId)?.label} · {rateRole}
                  </p>
                  <p className="text-sm text-[#111111]">
                    <strong className="text-base font-bold">
                      {SURROUNDINGS_SCORE_OPTIONS.find((o) => o.value === rateScore)?.label}
                    </strong>{' '}
                    {rateScore} / 5
                  </p>
                  {rateTags.length > 0 && (
                    <p className="text-xs text-[#333333]">{rateTags.join(' · ')}</p>
                  )}
                  {rateComment.trim() && (
                    <p className="text-xs text-[#5c5c5c] pt-1">{rateComment.trim()}</p>
                  )}
                </div>

                <p className="text-[11px] text-[#5c5c5c] mt-3">
                  Ratings will be published when the review service is connected.
                </p>

                <div className="mt-6 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setRateStep(1);
                      setRateItemId('');
                      setRateScore(null);
                      setRateTags([]);
                      setRateComment('');
                    }}
                    className="button button--secondary"
                  >
                    Rate something else
                  </button>
                  <button
                    type="button"
                    onClick={() => setRateModalOpen(false)}
                    className="button button--primary"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
