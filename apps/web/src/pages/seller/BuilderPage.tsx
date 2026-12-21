import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import * as apiServiceModule from '../../services/api';
import { geocodingApi, propertyApi, routingApi, type FormSectionSchema } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { evaluateBuilderCompleteness } from '../../utils/builderCompleteness';
import { MediaUploader, type MediaItem } from '../../components/common/MediaUploader';
import { LocationPicker } from '../../components/common/LocationPicker';
import { BuilderSummaryView } from '../../components/seller/BuilderSummaryView';
import { DynamicFields } from '../../components/seller/DynamicFields';
import {
  Building2,
  Search,
  ChevronDown,
  ChevronRight,
  Plus,
  Trash2,
  Copy,
  MapPin,
  Save,
  CheckCircle,
  AlertCircle,
  Upload,
  Calendar,
  Layers,
  Home,
  Check,
  X,
  Sparkles,
  Info,
  HelpCircle,
  Eye,
  ArrowRight
} from 'lucide-react';

export const BuilderPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { id: routeId } = useParams<{ id?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const draftStorageKey = `hiin_builder_draft_${user?.id || 'anon'}`;
  const hydratedKeyRef = useRef<string | null>(null);
  const [savedPropertyId, setSavedPropertyId] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [propertyStatus, setPropertyStatus] = useState<'draft' | 'pending_review' | 'published' | 'rejected' | 'suspended'>('draft');
  const [version, setVersion] = useState<number>(1);
  const [hasUnpublishedChanges, setHasUnpublishedChanges] = useState<boolean>(false);
  const [autosaveStatus, setAutosaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [savedAtLabel, setSavedAtLabel] = useState<string>('');
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [conflictLatest, setConflictLatest] = useState<any | null>(null);
  const [showMissingChecklist, setShowMissingChecklist] = useState<boolean>(false);
  const [highlightPublishUpdate, setHighlightPublishUpdate] = useState<boolean>(false);
  const [existingProperties, setExistingProperties] = useState<any[]>([]);
  const autosaveTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const topActionsRef = useRef<HTMLDivElement | null>(null);
  const versionRef = useRef<number>(1);
  const savedPropertyIdRef = useRef<number | null>(null);
  const inFlightSaveRef = useRef<Promise<number | null> | null>(null);

  versionRef.current = version;
  savedPropertyIdRef.current = savedPropertyId;

  const loadPropertyList = async () => {
    try {
      const list = await propertyApi.getSellerProperties();
      setExistingProperties(Array.isArray(list) ? list : []);
    } catch {
      try {
        const fallbackList = await propertyApi.getProperties();
        setExistingProperties(Array.isArray(fallbackList) ? fallbackList : []);
      } catch {
        setExistingProperties([]);
      }
    }
  };

  useEffect(() => {
    loadPropertyList();
  }, []);

  // Active Navigation in Sidebar
  const [activeGroup, setActiveGroup] = useState<'project_info_1' | 'project_info_2' | 'unit_level_info' | 'sales_reps'>('project_info_1');
  const [activeSubItem, setActiveSubItem] = useState<string>('project');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // ========================================================
  // FORM STATE: PROJECT INFO 1
  // ========================================================
  const [projectName, setProjectName] = useState('');
  const [builderName, setBuilderName] = useState('');
  const [reraNo, setReraNo] = useState('');
  const [projectType, setProjectType] = useState('Apartments (APT)');
  const [projectUSP, setProjectUSP] = useState('');
  const [projectOverview, setProjectOverview] = useState('');
  const [city, setCity] = useState('');
  const [area, setArea] = useState('');
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');

  // Scale & Density
  const [projectSizeAcres, setProjectSizeAcres] = useState('');
  const [noOfUnits, setNoOfUnits] = useState('');
  const [approachRoadWidth, setApproachRoadWidth] = useState('');

  // Phases
  const [phases, setPhases] = useState<Array<any>>([]);

  // Blocks
  const [blocks, setBlocks] = useState<Array<any>>([]);

  // Pricing
  const [pricingBasis, setPricingBasis] = useState('Super Built-up Area');
  const [baseRate, setBaseRate] = useState('');
  const [floorRisePremium, setFloorRisePremium] = useState('');
  const [facingPremiumDir, setFacingPremiumDir] = useState('East');
  const [facingPremiumPrice, setFacingPremiumPrice] = useState('');
  const [viewPremiumType, setViewPremiumType] = useState('');
  const [viewPremiumPrice, setViewPremiumPrice] = useState('');
  const [carParkingType, setCarParkingType] = useState('');
  const [carParkingPrice, setCarParkingPrice] = useState('');
  const [corpusFundBasis, setCorpusFundBasis] = useState<'lumpsum' | 'persft'>('persft');
  const [corpusFundAmount, setCorpusFundAmount] = useState('');
  const [fsiUsed, setFsiUsed] = useState('');
  const [maintenanceDeposit, setMaintenanceDeposit] = useState('');

  // Special Offer / Media / Contact
  const [photos, setPhotos] = useState<MediaItem[]>([]);
  const [offerImages, setOfferImages] = useState<MediaItem[]>([]);
  const [masterPlanImages, setMasterPlanImages] = useState<MediaItem[]>([]);
  const [openSpaceImages, setOpenSpaceImages] = useState<MediaItem[]>([]);
  const [towerSiteImages, setTowerSiteImages] = useState<MediaItem[]>([]);
  const [amenityImages, setAmenityImages] = useState<MediaItem[]>([]);
  const [documentsList, setDocumentsList] = useState<MediaItem[]>([]);
  const [documentsLlmConsent, setDocumentsLlmConsent] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [unitConfigurations, setUnitConfigurations] = useState<Array<any>>([]);

  // Special Offer / Media
  const [specialOfferText, setSpecialOfferText] = useState('');
  const [specialOfferEndDate, setSpecialOfferEndDate] = useState('');
  const [specialOfferDesc, setSpecialOfferDesc] = useState('');

  // Neighborhood / Custom Points (max 30)
  const [neighborhoodPoints, setNeighborhoodPoints] = useState<Array<any>>([]);
  const [pointCategoryFilter, setPointCategoryFilter] = useState<string>('all');
  const [newPointLoc, setNewPointLoc] = useState<{ latitude: number | null; longitude: number | null; address: string }>({ latitude: null, longitude: null, address: '' });
  const [newPointName, setNewPointName] = useState('');
  const [newPointType, setNewPointType] = useState<'neighbourhood' | 'liveability' | 'commute'>('neighbourhood');
  const [pointTypeFilter, setPointTypeFilter] = useState<'all' | 'neighbourhood' | 'liveability' | 'commute'>('all');
  const [newPointCategory, setNewPointCategory] = useState('metro');
  const [newPointNote, setNewPointNote] = useState('');
  const [newPointPublic, setNewPointPublic] = useState(true);
  const [suggestCategory, setSuggestCategory] = useState('school');
  const [suggestedPlaces, setSuggestedPlaces] = useState<Array<any>>([]);
  const [suggestSelected, setSuggestSelected] = useState<Record<number, boolean>>({});
  const [suggestLoading, setSuggestLoading] = useState(false);

  // ========================================================
  // FORM STATE: PROJECT INFO 2
  // ========================================================
  const [landscapedGreenArea, setLandscapedGreenArea] = useState('');
  const [aboutGreenArea, setAboutGreenArea] = useState('');
  const [greenAreaImageDesc, setGreenAreaImageDesc] = useState('');
  const [greenAreaEmail, setGreenAreaEmail] = useState('');
  const [greenAreaSelect, setGreenAreaSelect] = useState('');
  const [greenAreaDate, setGreenAreaDate] = useState('');
  const [greenAreaStairs, setGreenAreaStairs] = useState<'yes' | 'no'>('yes');

  // Indoor Amenities State
  const [indoorAmenities, setIndoorAmenities] = useState({
    multipurposeHall: { available: false, desc: '', floor: '' },
    indoorGym: { available: false, desc: '', floor: '' },
    gamesRoom: { available: false, desc: '', floor: '' },
    coWorking: { available: false, desc: '', floor: '' }
  });

  // Areas from Master Plan
  const [totalBuiltUpArea, setTotalBuiltUpArea] = useState('');
  const [totalSetbackArea, setTotalSetbackArea] = useState('');
  const [drivewaysArea, setDrivewaysArea] = useState('');

  // Sustainability & Smart Infrastructure
  const [sustainability, setSustainability] = useState({
    solarPower: '',
    rainwater: '',
    stp: '',
    evCharging: ''
  });
  const [unitValidationErrors, setUnitValidationErrors] = useState<Record<number, string>>({});

  // Outdoor Amenities, Cycling Infrastructure, Safety & Security (entered by builder)
  const [outdoorAmenities, setOutdoorAmenities] = useState({
    centralGreenArea: '',
    joggingTrackMeters: '',
    clubhouseSqFt: '',
    swimmingPool: false,
    sportsCourts: '',
    childrensPlayArea: false,
    amphitheatre: false,
    seniorCitizenZone: false,
    petPark: false,
    notes: '',
  });
  const [cyclingInfra, setCyclingInfra] = useState({
    trackLengthMeters: '',
    trackWidthMeters: '',
    surfaceType: '',
    dedicatedSeparatedTrack: false,
    bicycleParkingBays: '',
    ebikeChargingPoints: '',
    externalTrackLink: '',
    notes: '',
  });
  const [safetySecurity, setSafetySecurity] = useState({
    mannedSecurity24x7: false,
    cctvCoverage: '',
    accessControl: '',
    fireNocStatus: '',
    seismicZone: '',
    powerBackup: '',
    balconyRailingHeightM: '',
    notes: '',
  });
  const [statusOwnership, setStatusOwnership] = useState({
    constructionStatus: 'Under Construction',
    ownershipType: 'Freehold',
    possessionDate: '',
    reraRegistrationDate: '',
    landTitleStatus: '',
    approvingAuthority: '',
    notes: '',
    documents: [] as Array<{ name: string; category: string; sizeKb?: number; uploadedAt: string }>,
  });

  // ========================================================
  // FORM STATE: UNIT LEVEL INFO
  // ========================================================
  const [selectedFloor, setSelectedFloor] = useState(1);
  const [selectedArchetypes, setSelectedArchetypes] = useState<string[]>([
    'Living', 'Dining', 'Kitchen', 'Bedrooms', 'Toilets', 'Balcony', 'Utility'
  ]);

  const allArchetypes = [
    'Living', 'Dining', 'Kitchen', 'Utility', 'Bedrooms', 'Toilets',
    'Study', 'Balcony', 'Foyer', 'Store', 'Helper Room', 'Mud Room', 'Pooja', 'Special'
  ];

  const toggleArchetype = (arch: string) => {
    setSelectedArchetypes(prev =>
      prev.includes(arch) ? prev.filter(a => a !== arch) : [...prev, arch]
    );
  };

  const handleAddPhase = () => {
    const newId = phases.length + 1;
    setPhases(prev => [
      ...prev,
      {
        id: newId,
        name: `Phase ${newId}`,
        reraNo: '',
        sizeAcres: '',
        startDate: '',
        possessionDate: '',
        salesStatus: 'Open for Sales',
        phaseStatus: 'Upcoming',
        notes: ''
      }
    ]);
    showToast(`Added Phase ${newId}`);
  };

  const handleAddBlock = () => {
    const nextLetter = String.fromCharCode(65 + blocks.length);
    const newId = blocks.length + 1;
    setBlocks(prev => [
      ...prev,
      {
        id: newId,
        phase: 'Phase 1',
        name: `Tower ${nextLetter}`,
        floors: '',
        unitsPerFloor: '',
        passengerLifts: '',
        serviceLifts: '',
        refugeFloor: '',
        visitorParking: false,
        podiumUnderneath: false,
        terrace: false
      }
    ]);
    showToast(`Added Tower ${nextLetter}`);
  };

  const [activeSchemaSections, setActiveSchemaSections] = useState<FormSectionSchema[]>([]);
  const [formSchemaVersion, setFormSchemaVersion] = useState<number | null>(null);
  const [dynamicFields, setDynamicFields] = useState<Record<string, any>>({});

  useEffect(() => {
    let mounted = true;
    const loader =
      'formSchemaApi' in apiServiceModule && apiServiceModule.formSchemaApi?.getActive
        ? apiServiceModule.formSchemaApi.getActive()
        : null;
    if (loader) {
      loader
        .then((data) => {
          if (!mounted || !data) return;
          setActiveSchemaSections(Array.isArray(data.sections) ? data.sections : []);
          if (data.version != null) setFormSchemaVersion(data.version);
        })
        .catch(() => {
          /* fallback to static schema when offline or unmocked */
        });
    }
    return () => {
      mounted = false;
    };
  }, []);

  const handleDynamicFieldChange = (key: string, value: any) => {
    setDynamicFields((prev) => ({ ...prev, [key]: value }));
    setIsDirty(true);
  };

  const navigateToSection = (sectionId: string, fieldKey?: string) => {
    const focusTarget = () => {
      setTimeout(() => {
        if (typeof document === 'undefined') return;
        const selectors = [
          fieldKey ? `[data-field-key="${fieldKey}"]` : '',
          fieldKey ? `#dyn-${fieldKey}` : '',
          fieldKey ? `[name="${fieldKey}"]` : '',
          `[data-section-key="${sectionId}"]`,
        ].filter(Boolean);
        for (const sel of selectors) {
          const el = document.querySelector(sel) as HTMLElement | null;
          if (el) {
            el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
            if (typeof el.focus === 'function') el.focus();
            break;
          }
        }
      }, 50);
    };
    const customSec = activeSchemaSections.find((s) => s.section_key === sectionId && !s.is_system);
    if (customSec) {
      setActiveGroup((customSec.group_name as any) || 'project_info_1');
      setActiveSubItem(customSec.section_key);
      focusTarget();
      return;
    }
    const group2 = new Set([
      'amenities',
      'outdoor_amenities',
      'indoor_amenities',
      'master_plan_areas',
      'sustainability',
      'safety_security',
    ]);
    if (sectionId === 'project_location') {
      setActiveGroup('project_info_1');
      setActiveSubItem('project');
      focusTarget();
      return;
    }
    if (sectionId === 'unit_configuration') {
      setActiveGroup('unit_level_info');
      setActiveSubItem('unit_configuration');
      focusTarget();
      return;
    }
    if (group2.has(sectionId)) {
      setActiveGroup('project_info_2');
      setActiveSubItem(sectionId === 'amenities' ? 'outdoor_amenities' : sectionId);
      focusTarget();
      return;
    }
    setActiveGroup('project_info_1');
    setActiveSubItem(sectionId);
    focusTarget();
  };

  const renderSchemaSystemFields = (
    sectionKey: string,
    fallbackFields: Array<{
      field_key: string;
      label: string;
      field_type: string;
      is_required?: boolean;
      placeholder?: string;
      options?: string[];
    }>,
    values: Record<string, any>,
    onChangeField: (fieldKey: string, value: any) => void,
    testId: string
  ) => {
    const sec = activeSchemaSections.find((s) => s.section_key === sectionKey);
    const schemaActiveFields = (sec?.fields || []).filter((f) => f.is_active !== false);
    const hasSchemaSystem = schemaActiveFields.some((f) => f.is_system);
    const customFieldsForSec = schemaActiveFields.filter((f) => !f.is_system);
    const fallbackByKey = new Map(fallbackFields.map((f) => [f.field_key, f]));
    const baseFields: any[] = hasSchemaSystem
      ? schemaActiveFields.map((f) => {
          const fb = fallbackByKey.get(f.field_key);
          return {
            ...f,
            placeholder: f.placeholder || fb?.placeholder || '',
            options:
              Array.isArray(f.options) && f.options.length > 0
                ? f.options
                : (fb?.options || []).map((o, idx) => ({
                    option_value: o,
                    option_label: o,
                    sort_order: idx,
                    is_active: true,
                  })),
          };
        })
      : [
          ...fallbackFields.map((fb, idx) => ({
            id: -(idx + 1),
            section_id: 0,
            section_key: sectionKey,
            field_key: fb.field_key,
            label: fb.label,
            field_type: fb.field_type,
            placeholder: fb.placeholder || '',
            is_required: Boolean(fb.is_required),
            visible_to_buyers: true,
            is_system: true,
            is_active: true,
            storage_target: '',
            ai_role_tag: 'none',
            sort_order: idx * 10,
            options: (fb.options || []).map((o, oIdx) => ({
              option_value: o,
              option_label: o,
              sort_order: oIdx,
              is_active: true,
            })),
          })),
          ...customFieldsForSec,
        ];

    const customKeySet = new Set(customFieldsForSec.map((f) => f.field_key));
    return (
      <DynamicFields
        fields={baseFields}
        values={{ ...dynamicFields, ...values }}
        onChange={(k, v) => {
          if (customKeySet.has(k)) {
            handleDynamicFieldChange(k, v);
          } else {
            onChangeField(k, v);
          }
        }}
        includeSystem
        bare
        dataTestId={testId}
      />
    );
  };

  const getCompositeSubFieldMeta = (sectionKey: string, fieldKey: string, subKey: string, fallbackLabel: string, fallbackRequired = false) => {
    const sec = activeSchemaSections.find((s) => s.section_key === sectionKey);
    const fld = (sec?.fields || []).find((f) => f.field_key === fieldKey);
    const subFields = Array.isArray((fld as any)?.validation?.sub_fields)
      ? ((fld as any).validation.sub_fields as Array<{ key: string; label: string; required?: boolean }>)
      : [];
    const match = subFields.find((sf) => sf.key === subKey);
    return {
      label: match?.label || fallbackLabel,
      required: match ? Boolean(match.required) : fallbackRequired,
    };
  };

  const getSchemaFieldMeta = (fieldKey: string, fallbackLabel: string, fallbackRequired = false) => {
    for (const sec of activeSchemaSections) {
      const f = (sec.fields || []).find((fld) => fld.field_key === fieldKey);
      if (f) {
        return {
          label: f.label || fallbackLabel,
          required: Boolean(f.is_required),
          active: sec.is_active !== false && f.is_active !== false,
          tooltip: f.tooltip || '',
          helpText: f.help_text || '',
        };
      }
    }
    return { label: fallbackLabel, required: fallbackRequired, active: true, tooltip: '', helpText: '' };
  };

  const completeness = useMemo(
    () =>
      evaluateBuilderCompleteness({
        projectName,
        builderName: builderName || user?.full_name || '',
        projectType,
        city,
        area,
        latitude,
        longitude,
        projectSizeAcres,
        noOfUnits,
        constructionStatus: statusOwnership.constructionStatus,
        possessionDate: statusOwnership.possessionDate || phases[0]?.possessionDate || '',
        phases,
        blocks,
        unitConfigurations,
        pricingBasis,
        baseRate,
        photos,
        contactName: contactName || user?.full_name || '',
        contactPhone,
        contactEmail: contactEmail || user?.email || '',
        reraNo,
        projectUSP,
        projectOverview,
        approachRoadWidth,
        dynamicFields,
      }, activeSchemaSections),
    [
      projectName, builderName, user?.full_name, user?.email, projectType, city, area,
      latitude, longitude, projectSizeAcres, noOfUnits, statusOwnership, phases, blocks,
      unitConfigurations, pricingBasis, baseRate, photos, contactName, contactPhone, contactEmail,
      reraNo, projectUSP, projectOverview, approachRoadWidth,
      dynamicFields, activeSchemaSections,
    ]
  );

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const buildSummaryPropertyData = () => ({
    id: savedPropertyId,
    status: propertyStatus,
    has_unpublished_changes: hasUnpublishedChanges,
    version,
    name: projectName.trim(),
    property_type: projectType || '',
    city: city.trim(),
    locality: area.trim(),
    address: address.trim(),
    latitude: latitude ? parseFloat(latitude) : null,
    longitude: longitude ? parseFloat(longitude) : null,
    area: parseFloat(projectSizeAcres) || undefined,
    acreage: parseFloat(projectSizeAcres) || undefined,
    unit_count: parseInt(noOfUnits, 10) || undefined,
    seller_name: builderName.trim(),
    seller_contact: contactPhone.trim() || contactEmail.trim(),
    possession_date: statusOwnership.possessionDate || phases[0]?.possessionDate || '',
    construction_status: statusOwnership.constructionStatus || '',
    rera_number: reraNo.trim(),
    survey_number: reraNo.trim(),
    usp: projectUSP.trim(),
    overview: projectOverview.trim(),
    description: projectOverview.trim() || projectUSP.trim(),
    photos,
    documents: documentsList,
    modules_data: {
      pricing_basis: pricingBasis,
      pricing_breakdown: {
        pricing_basis: pricingBasis,
        base_rate: parseFloat(baseRate) || undefined,
        floor_rise: parseFloat(floorRisePremium) || undefined,
      },
      phases,
      towers: blocks,
      unit_configurations: unitConfigurations,
      master_plan: { acreage: parseFloat(projectSizeAcres) || undefined, images: masterPlanImages },
      offers: specialOfferText ? [{ title: specialOfferText, valid_till: specialOfferEndDate, description: specialOfferDesc }] : [],
      outdoor_amenities: outdoorAmenities,
      indoor_amenities: indoorAmenities,
      sustainability,
      safety: safetySecurity,
      status_ownership: statusOwnership,
      neighborhood_points: neighborhoodPoints,
      contact: {
        name: contactName.trim(),
        phone: contactPhone.trim(),
        email: contactEmail.trim(),
      },
    },
  });

  const derivedAskingPrice = useMemo(() => {
    const prices = unitConfigurations
      .map((u) => Number(String(u?.price ?? '').replace(/[^0-9.]/g, '')))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (prices.length > 0) {
      const minP = Math.min(...prices);
      const maxP = Math.max(...prices);
      const fmt = (n: number) => (n >= 10000000 ? `₹${(n / 10000000).toFixed(2).replace(/\.00$/, '')} Cr` : n >= 100000 ? `₹${(n / 100000).toFixed(2).replace(/\.00$/, '')} L` : `₹${n.toLocaleString()}`);
      return minP === maxP ? fmt(minP) : `${fmt(minP)} – ${fmt(maxP)}`;
    }
    if (baseRate && Number(baseRate) > 0) {
      return `₹${Number(baseRate).toLocaleString()} / sq ft`;
    }
    return undefined;
  }, [unitConfigurations, baseRate]);

  const buildPayload = (overrideModules?: Record<string, any>) => ({
    name: projectName.trim(),
    property_type: projectType || 'apartment',
    state: 'India',
    district: city || 'Not specified',
    city: city || 'Not specified',
    locality: area || 'Not specified',
    address: address || 'Address not provided',
    latitude: latitude ? parseFloat(latitude) : 0,
    longitude: longitude ? parseFloat(longitude) : 0,
    area: parseFloat(projectSizeAcres) || 0,
    area_unit: projectSizeAcres ? 'acres' : 'sq ft',
    asking_price: derivedAskingPrice,
    total_price: undefined,
    description: projectOverview || projectUSP || projectName,
    seller_name: builderName || contactName || user?.full_name || 'Builder',
    seller_contact: contactPhone || contactEmail || user?.email || 'contact@builder.local',
    floors: blocks[0]?.floors || undefined,
    towers: blocks.length || undefined,
    unit_count: parseInt(noOfUnits, 10) || undefined,
    possession_date: statusOwnership.possessionDate || phases[0]?.possessionDate || 'Not provided',
    construction_status: statusOwnership.constructionStatus || 'Not provided',
    rera_number: reraNo || undefined,
    survey_number: reraNo || undefined,
    usp: projectUSP || undefined,
    overview: projectOverview || undefined,
    acreage: parseFloat(projectSizeAcres) || undefined,
    photos,
    documents: documentsList,
    site_plan_url: masterPlanImages[0]?.url || undefined,
    brochure_url: documentsList[0]?.url || undefined,
    status: propertyStatus,
    version,
    form_schema_version: formSchemaVersion || undefined,
    modules_data: {
      dynamic_fields: dynamicFields,
      pricing_basis: pricingBasis,
      pricing_breakdown: {
        pricing_basis: pricingBasis,
        base_rate: parseFloat(baseRate) || undefined,
        floor_rise: parseFloat(floorRisePremium) || undefined,
        facing_premium_dir: facingPremiumDir,
        facing_premium_price: parseFloat(facingPremiumPrice) || undefined,
        view_premium_type: viewPremiumType,
        view_premium_price: parseFloat(viewPremiumPrice) || undefined,
        car_parking_type: carParkingType,
        car_parking_price: parseFloat(carParkingPrice) || undefined,
        corpus_fund_basis: corpusFundBasis,
        corpus_fund_amount: parseFloat(corpusFundAmount) || undefined,
        fsi_used: fsiUsed,
        maintenance_deposit: maintenanceDeposit,
      },
      phases,
      towers: blocks,
      unit_configurations: unitConfigurations,
      master_plan: { acreage: parseFloat(projectSizeAcres) || undefined, images: masterPlanImages },
      scale_density: { approachRoadWidth },
      master_plan_areas: {
        totalBuiltUpArea,
        totalSetbackArea,
        drivewaysArea,
      },
      open_space: {
        landscapedGreenArea,
        aboutGreenArea,
      },
      offers: specialOfferText ? [{ title: specialOfferText, valid_till: specialOfferEndDate, description: specialOfferDesc, image_url: offerImages[0]?.url || '' }] : [],
      media_slots: {
        offer_images: offerImages,
        master_plan_images: masterPlanImages,
        open_space_images: openSpaceImages,
        tower_site_images: towerSiteImages,
        amenity_images: amenityImages,
      },
      outdoor_amenities: outdoorAmenities,
      indoor_amenities: indoorAmenities,
      cycling_infrastructure: cyclingInfra,
      safety: safetySecurity,
      sustainability,
      status_ownership: statusOwnership,
      neighborhood_points: neighborhoodPoints,
      contact: {
        name: contactName || builderName || user?.full_name || '',
        phone: contactPhone,
        email: contactEmail || user?.email || '',
      },
      ...(overrideModules || {}),
    },
  });

  const handleSave = async (_arg?: boolean | React.MouseEvent, silent = false, overrideModules?: Record<string, any>): Promise<number | null> => {
    if (!projectName.trim()) {
      if (!silent) showToast('Please enter a Project Name before saving.');
      return null;
    }
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    if (inFlightSaveRef.current) {
      try {
        await inFlightSaveRef.current;
      } catch {
        // Proceed after previous save settles
      }
    }

    const runSave = async (): Promise<number | null> => {
      setIsSaving(true);
      setAutosaveStatus('saving');
      try {
        const payload: any = buildPayload(overrideModules);
        payload.version = versionRef.current;
        let propId = savedPropertyIdRef.current;
        let savedResp: any;
        if (!propId) {
          payload.status = 'draft';
          savedResp = await propertyApi.createProperty(payload);
          propId = savedResp.id;
          savedPropertyIdRef.current = propId;
          setSavedPropertyId(propId);
          setSearchParams({ propertyId: String(propId) }, { replace: true });
        } else {
          savedResp = await propertyApi.updateProperty(propId, payload);
        }
        if (savedResp?.version != null) {
          versionRef.current = savedResp.version;
          setVersion(savedResp.version);
        }
        if (savedResp?.status) setPropertyStatus(savedResp.status);
        setHasUnpublishedChanges(Boolean(savedResp?.has_unpublished_changes));
        setIsDirty(false);
        setConflictLatest(null);
        setAutosaveStatus('saved');
        const now = new Date();
        setSavedAtLabel(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        if (!silent) {
          if (savedResp?.status === 'published' || savedResp?.has_unpublished_changes) {
            setHighlightPublishUpdate(true);
            if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
            highlightTimerRef.current = window.setTimeout(() => {
              setHighlightPublishUpdate(false);
            }, 8000);
            if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
            topActionsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
            showToast(`Saved changes! Click "Update & Publish" at the top to make them live.`);
          } else {
            showToast(`Saved "${projectName}" (ID #${propId}) as Draft.`);
          }
          loadPropertyList();
        }
        return propId;
      } catch (err: any) {
        setAutosaveStatus('error');
        if (err?.response?.status === 401) {
          showToast('Your session expired, please sign in again');
          navigate('/login', {
            state: {
              from: { pathname: location.pathname, search: location.search },
              sessionExpired: true,
            },
          });
        } else if (err?.response?.status === 409) {
          setConflictLatest(err.response.data?.detail?.latest || {});
          setIsDirty(false);
          if (autosaveTimerRef.current) {
            window.clearTimeout(autosaveTimerRef.current);
            autosaveTimerRef.current = null;
          }
          showToast('Conflict: this property was updated in another tab.');
        } else if (!silent) {
          showToast(err?.response?.data?.detail?.message || err?.response?.data?.detail || 'Save failed.');
        }
        return null;
      } finally {
        setIsSaving(false);
        inFlightSaveRef.current = null;
      }
    };

    const p = runSave();
    inFlightSaveRef.current = p;
    return p;
  };

  useEffect(() => {
    if (!isDirty || !projectName.trim() || conflictLatest) return;
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(() => {
      handleSave(false, true);
    }, 2000);
    return () => {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    };
  }, [isDirty, projectName, city, area, address, latitude, longitude, projectSizeAcres, noOfUnits, phases, blocks, unitConfigurations, baseRate, photos]);

  const handlePublishClick = async () => {
    if (!completeness.complete) {
      setShowMissingChecklist(true);
      showToast(`Complete ${completeness.missing.length} required item(s) before publishing.`);
      return;
    }
    const propId = await handleSave(false, true);
    if (propId) {
      navigate(`/builder/properties/${propId}/review`);
    }
  };

  const handlePublishChangesNow = async () => {
    if (!savedPropertyId) return;
    const propId = await handleSave(false, true);
    if (!propId) return;
    try {
      const pubVer = typeof versionRef.current === 'number' ? versionRef.current : typeof version === 'number' ? version : undefined;
      const pub = await propertyApi.publishProperty(propId, pubVer);
      setPropertyStatus((pub.status as 'draft' | 'pending_review' | 'published' | 'rejected' | 'suspended') || 'pending_review');
      setHasUnpublishedChanges(false);
      setHighlightPublishUpdate(false);
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
      if ((pub as any).version != null) {
        versionRef.current = (pub as any).version;
        setVersion((pub as any).version);
      }
      showToast('Published live! Your listing is now visible to customers.');
      await loadPropertyList();
    } catch (err: any) {
      showToast(err?.response?.data?.detail?.message || 'Publish failed.');
    }
  };

  const handleUnpublishClick = async () => {
    if (!savedPropertyId) return;
    try {
      const unpub = await propertyApi.unpublishProperty(savedPropertyId);
      setPropertyStatus('draft');
      setHasUnpublishedChanges(false);
      if ((unpub as any).version != null) setVersion((unpub as any).version);
      showToast(`Unpublished "${projectName}". It is now a draft.`);
      await loadPropertyList();
    } catch (err: any) {
      showToast(err?.response?.data?.detail || 'Unpublish failed.');
    }
  };

  const handleSelectProperty = async (propId: number) => {
    try {
      const p: any = await propertyApi.getSellerProperty(propId);
      savedPropertyIdRef.current = p.id;
      setSavedPropertyId(p.id);
      setSearchParams({ propertyId: String(p.id) }, { replace: true });
      setPropertyStatus(p.status === 'published' ? 'published' : p.status === 'pending_review' ? 'pending_review' : 'draft');
      const nextVer = p.version || 1;
      versionRef.current = nextVer;
      setVersion(nextVer);
      setHasUnpublishedChanges(Boolean(p.has_unpublished_changes));
      setIsDirty(false);
      setConflictLatest(null);
      setProjectName(p.name || '');
      setBuilderName(p.seller_name || '');
      setReraNo(p.rera_number || p.survey_number || '');
      setProjectUSP(p.usp || '');
      setProjectOverview(p.overview || p.description || '');
      setCity(p.city || '');
      setArea(p.locality || '');
      setAddress(p.address || '');
      setLatitude(p.latitude != null ? String(p.latitude) : '');
      setLongitude(p.longitude != null ? String(p.longitude) : '');
      if (p.unit_count != null) setNoOfUnits(String(p.unit_count));
      if (p.acreage != null) setProjectSizeAcres(String(p.acreage));
      if (Array.isArray(p.photos)) setPhotos(p.photos);
      if (Array.isArray(p.documents)) setDocumentsList(p.documents);
      const md = p.modules_data || {};
      if (md.media_slots) {
        if (Array.isArray(md.media_slots.offer_images)) setOfferImages(md.media_slots.offer_images);
        if (Array.isArray(md.media_slots.master_plan_images)) setMasterPlanImages(md.media_slots.master_plan_images);
        if (Array.isArray(md.media_slots.open_space_images)) setOpenSpaceImages(md.media_slots.open_space_images);
        if (Array.isArray(md.media_slots.tower_site_images)) setTowerSiteImages(md.media_slots.tower_site_images);
        if (Array.isArray(md.media_slots.amenity_images)) setAmenityImages(md.media_slots.amenity_images);
      }
      if (Array.isArray(md.phases)) setPhases(md.phases);
      if (Array.isArray(md.towers)) setBlocks(md.towers);
      if (Array.isArray(md.unit_configurations)) setUnitConfigurations(md.unit_configurations);
      if (md.pricing_breakdown) {
        if (md.pricing_breakdown.base_rate != null) setBaseRate(String(md.pricing_breakdown.base_rate));
        if (md.pricing_breakdown.floor_rise != null) setFloorRisePremium(String(md.pricing_breakdown.floor_rise));
        if (md.pricing_breakdown.facing_premium_dir) setFacingPremiumDir(String(md.pricing_breakdown.facing_premium_dir));
        if (md.pricing_breakdown.facing_premium_price != null) setFacingPremiumPrice(String(md.pricing_breakdown.facing_premium_price));
        if (md.pricing_breakdown.view_premium_type) setViewPremiumType(String(md.pricing_breakdown.view_premium_type));
        if (md.pricing_breakdown.view_premium_price != null) setViewPremiumPrice(String(md.pricing_breakdown.view_premium_price));
        if (md.pricing_breakdown.car_parking_type) setCarParkingType(String(md.pricing_breakdown.car_parking_type));
        if (md.pricing_breakdown.car_parking_price != null) setCarParkingPrice(String(md.pricing_breakdown.car_parking_price));
        if (md.pricing_breakdown.corpus_fund_basis) setCorpusFundBasis(md.pricing_breakdown.corpus_fund_basis);
        if (md.pricing_breakdown.corpus_fund_amount != null) setCorpusFundAmount(String(md.pricing_breakdown.corpus_fund_amount));
        if (md.pricing_breakdown.fsi_used != null) setFsiUsed(String(md.pricing_breakdown.fsi_used));
        if (md.pricing_breakdown.maintenance_deposit != null) setMaintenanceDeposit(String(md.pricing_breakdown.maintenance_deposit));
      }
      if (md.pricing_basis) setPricingBasis(md.pricing_basis);
      if (md.scale_density?.approachRoadWidth != null) {
        setApproachRoadWidth(String(md.scale_density.approachRoadWidth));
      }
      if (md.open_space) {
        if (md.open_space.landscapedGreenArea != null) setLandscapedGreenArea(String(md.open_space.landscapedGreenArea));
        if (md.open_space.aboutGreenArea != null) setAboutGreenArea(String(md.open_space.aboutGreenArea));
      }
      if (md.master_plan_areas) {
        if (md.master_plan_areas.totalBuiltUpArea != null) setTotalBuiltUpArea(String(md.master_plan_areas.totalBuiltUpArea));
        if (md.master_plan_areas.totalSetbackArea != null) setTotalSetbackArea(String(md.master_plan_areas.totalSetbackArea));
        if (md.master_plan_areas.drivewaysArea != null) setDrivewaysArea(String(md.master_plan_areas.drivewaysArea));
      }
      if (Array.isArray(md.offers) && md.offers[0]) {
        if (md.offers[0].title) setSpecialOfferText(String(md.offers[0].title));
        if (md.offers[0].valid_till) setSpecialOfferEndDate(String(md.offers[0].valid_till));
        if (md.offers[0].description) setSpecialOfferDesc(String(md.offers[0].description));
      }
      if (md.contact) {
        setContactName(md.contact.name || '');
        setContactPhone(md.contact.phone || '');
        setContactEmail(md.contact.email || '');
      }
      if (md.outdoor_amenities) setOutdoorAmenities((prev) => ({ ...prev, ...md.outdoor_amenities }));
      if (md.indoor_amenities) setIndoorAmenities((prev) => ({ ...prev, ...md.indoor_amenities }));
      if (md.cycling_infrastructure) setCyclingInfra((prev) => ({ ...prev, ...md.cycling_infrastructure }));
      if (md.safety) setSafetySecurity((prev) => ({ ...prev, ...md.safety }));
      if (md.sustainability) setSustainability((prev) => ({ ...prev, ...md.sustainability }));
      if (md.status_ownership) setStatusOwnership((prev) => ({ ...prev, ...md.status_ownership }));
      if (Array.isArray(md.neighborhood_points)) setNeighborhoodPoints(md.neighborhood_points);
      if (md.dynamic_fields && typeof md.dynamic_fields === 'object') {
        setDynamicFields(md.dynamic_fields);
      } else {
        setDynamicFields({});
      }
      setActiveGroup('project_info_1');
      setActiveSubItem('project');
      if (p.status === 'rejected') {
        setShowMissingChecklist(true);
      }
      showToast(`Loaded "${p.name}" (ID #${p.id}) for editing`);
    } catch {
      showToast('Failed to load property details.');
    }
  };

  const handleNewProperty = () => {
    try {
      localStorage.removeItem(draftStorageKey);
    } catch {
      /* ignore storage errors */
    }
    setSearchParams({}, { replace: true });
    setSavedPropertyId(null);
    setVersion(1);
    setPropertyStatus('draft');
    setHasUnpublishedChanges(false);
    setIsDirty(false);
    setProjectName('');
    setBuilderName('');
    setReraNo('');
    setProjectType('Apartments (APT)');
    setProjectUSP('');
    setProjectOverview('');
    setCity('');
    setArea('');
    setAddress('');
    setLatitude('');
    setLongitude('');
    setProjectSizeAcres('');
    setNoOfUnits('');
    setApproachRoadWidth('');
    setPhases([]);
    setBlocks([]);
    setUnitConfigurations([]);
    setBaseRate('');
    setPhotos([]);
    setDocumentsList([]);
    setActiveGroup('project_info_1');
    setActiveSubItem('project');
    showToast('Ready to create a new property');
  };

  // Restore draft on mount (from ?propertyId= or localStorage) so reload never loses entered data
  useEffect(() => {
    if (hydratedKeyRef.current === draftStorageKey) return;
    hydratedKeyRef.current = draftStorageKey;
    const urlPropId = parseInt(routeId || searchParams.get('propertyId') || '', 10);
    let restoredId: number | null = null;
    try {
      const raw = localStorage.getItem(draftStorageKey);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && typeof d === 'object' && (!urlPropId || d.savedPropertyId === urlPropId)) {
          if (d.savedPropertyId) {
            restoredId = d.savedPropertyId;
            setSavedPropertyId(d.savedPropertyId);
            savedPropertyIdRef.current = d.savedPropertyId;
          }
          if (d.version) {
            setVersion(d.version);
            versionRef.current = d.version;
          }
          if (d.activeGroup) setActiveGroup(d.activeGroup);
          if (d.activeSubItem) setActiveSubItem(d.activeSubItem);
          if (typeof d.projectName === 'string') setProjectName(d.projectName);
          if (typeof d.builderName === 'string') setBuilderName(d.builderName);
          if (typeof d.reraNo === 'string') setReraNo(d.reraNo);
          if (typeof d.projectType === 'string') setProjectType(d.projectType);
          if (typeof d.projectUSP === 'string') setProjectUSP(d.projectUSP);
          if (typeof d.projectOverview === 'string') setProjectOverview(d.projectOverview);
          if (typeof d.city === 'string') setCity(d.city);
          if (typeof d.area === 'string') setArea(d.area);
          if (typeof d.address === 'string') setAddress(d.address);
          if (typeof d.latitude === 'string') setLatitude(d.latitude);
          if (typeof d.longitude === 'string') setLongitude(d.longitude);
          if (typeof d.projectSizeAcres === 'string') setProjectSizeAcres(d.projectSizeAcres);
          if (typeof d.noOfUnits === 'string') setNoOfUnits(d.noOfUnits);
          if (typeof d.approachRoadWidth === 'string') setApproachRoadWidth(d.approachRoadWidth);
          if (Array.isArray(d.phases)) setPhases(d.phases);
          if (Array.isArray(d.blocks)) setBlocks(d.blocks);
          if (typeof d.pricingBasis === 'string') setPricingBasis(d.pricingBasis);
          if (typeof d.baseRate === 'string') setBaseRate(d.baseRate);
          if (typeof d.floorRisePremium === 'string') setFloorRisePremium(d.floorRisePremium);
          if (typeof d.facingPremiumDir === 'string') setFacingPremiumDir(d.facingPremiumDir);
          if (typeof d.facingPremiumPrice === 'string') setFacingPremiumPrice(d.facingPremiumPrice);
          if (typeof d.viewPremiumType === 'string') setViewPremiumType(d.viewPremiumType);
          if (typeof d.viewPremiumPrice === 'string') setViewPremiumPrice(d.viewPremiumPrice);
          if (typeof d.carParkingType === 'string') setCarParkingType(d.carParkingType);
          if (typeof d.carParkingPrice === 'string') setCarParkingPrice(d.carParkingPrice);
          if (d.corpusFundBasis === 'lumpsum' || d.corpusFundBasis === 'persft') setCorpusFundBasis(d.corpusFundBasis);
          if (typeof d.corpusFundAmount === 'string') setCorpusFundAmount(d.corpusFundAmount);
          if (typeof d.fsiUsed === 'string') setFsiUsed(d.fsiUsed);
          if (typeof d.maintenanceDeposit === 'string') setMaintenanceDeposit(d.maintenanceDeposit);
          if (Array.isArray(d.photos)) setPhotos(d.photos);
          if (Array.isArray(d.offerImages)) setOfferImages(d.offerImages);
          if (Array.isArray(d.masterPlanImages)) setMasterPlanImages(d.masterPlanImages);
          if (Array.isArray(d.openSpaceImages)) setOpenSpaceImages(d.openSpaceImages);
          if (Array.isArray(d.towerSiteImages)) setTowerSiteImages(d.towerSiteImages);
          if (Array.isArray(d.amenityImages)) setAmenityImages(d.amenityImages);
          if (Array.isArray(d.documentsList)) setDocumentsList(d.documentsList);
          if (typeof d.documentsLlmConsent === 'boolean') setDocumentsLlmConsent(d.documentsLlmConsent);
          if (typeof d.contactName === 'string') setContactName(d.contactName);
          if (typeof d.contactPhone === 'string') setContactPhone(d.contactPhone);
          if (typeof d.contactEmail === 'string') setContactEmail(d.contactEmail);
          if (Array.isArray(d.unitConfigurations)) setUnitConfigurations(d.unitConfigurations);
          if (typeof d.specialOfferText === 'string') setSpecialOfferText(d.specialOfferText);
          if (typeof d.specialOfferEndDate === 'string') setSpecialOfferEndDate(d.specialOfferEndDate);
          if (typeof d.specialOfferDesc === 'string') setSpecialOfferDesc(d.specialOfferDesc);
          if (Array.isArray(d.neighborhoodPoints)) setNeighborhoodPoints(d.neighborhoodPoints);
          if (typeof d.landscapedGreenArea === 'string') setLandscapedGreenArea(d.landscapedGreenArea);
          if (typeof d.aboutGreenArea === 'string') setAboutGreenArea(d.aboutGreenArea);
          if (typeof d.greenAreaImageDesc === 'string') setGreenAreaImageDesc(d.greenAreaImageDesc);
          if (typeof d.greenAreaEmail === 'string') setGreenAreaEmail(d.greenAreaEmail);
          if (typeof d.greenAreaSelect === 'string') setGreenAreaSelect(d.greenAreaSelect);
          if (typeof d.greenAreaDate === 'string') setGreenAreaDate(d.greenAreaDate);
          if (d.greenAreaStairs === 'yes' || d.greenAreaStairs === 'no') setGreenAreaStairs(d.greenAreaStairs);
          if (d.indoorAmenities && typeof d.indoorAmenities === 'object') setIndoorAmenities((prev) => ({ ...prev, ...d.indoorAmenities }));
          if (typeof d.totalBuiltUpArea === 'string') setTotalBuiltUpArea(d.totalBuiltUpArea);
          if (typeof d.totalSetbackArea === 'string') setTotalSetbackArea(d.totalSetbackArea);
          if (typeof d.drivewaysArea === 'string') setDrivewaysArea(d.drivewaysArea);
          if (d.sustainability && typeof d.sustainability === 'object') setSustainability((prev) => ({ ...prev, ...d.sustainability }));
          if (d.outdoorAmenities && typeof d.outdoorAmenities === 'object') setOutdoorAmenities((prev) => ({ ...prev, ...d.outdoorAmenities }));
          if (d.cyclingInfra && typeof d.cyclingInfra === 'object') setCyclingInfra((prev) => ({ ...prev, ...d.cyclingInfra }));
          if (d.safetySecurity && typeof d.safetySecurity === 'object') setSafetySecurity((prev) => ({ ...prev, ...d.safetySecurity }));
          if (d.statusOwnership && typeof d.statusOwnership === 'object') setStatusOwnership((prev) => ({ ...prev, ...d.statusOwnership }));
        }
      }
    } catch {
      /* ignore corrupted draft */
    }

    if (urlPropId > 0 && restoredId !== urlPropId) {
      handleSelectProperty(urlPropId);
      return;
    }

    // Sync latest server version when resuming a saved draft so autosave never hits stale 409 conflicts
    if (restoredId && restoredId > 0) {
      propertyApi
        .getSellerProperty(restoredId)
        .then((p: any) => {
          if (p?.version != null) {
            versionRef.current = p.version;
            setVersion(p.version);
          }
          if (p?.status) {
            setPropertyStatus(p.status === 'published' ? 'published' : p.status === 'pending_review' ? 'pending_review' : 'draft');
          }
          setHasUnpublishedChanges(Boolean(p?.has_unpublished_changes));
          setConflictLatest(null);
        })
        .catch(() => {
          /* ignore background version sync error */
        });
    }
  }, [draftStorageKey]);

  // Persist in-progress form state to localStorage on every change
  useEffect(() => {
    if (hydratedKeyRef.current !== draftStorageKey) return;
    try {
      const hasAnyContent = Boolean(
        savedPropertyId ||
        projectName ||
        builderName ||
        reraNo ||
        city ||
        area ||
        address ||
        projectUSP ||
        projectOverview ||
        projectSizeAcres ||
        noOfUnits ||
        baseRate ||
        phases.length ||
        blocks.length ||
        unitConfigurations.length ||
        photos.length ||
        documentsList.length ||
        neighborhoodPoints.length
      );
      if (!hasAnyContent) return;
      localStorage.setItem(
        draftStorageKey,
        JSON.stringify({
          savedPropertyId,
          version,
          activeGroup,
          activeSubItem,
          projectName,
          builderName,
          reraNo,
          projectType,
          projectUSP,
          projectOverview,
          city,
          area,
          address,
          latitude,
          longitude,
          projectSizeAcres,
          noOfUnits,
          approachRoadWidth,
          phases,
          blocks,
          pricingBasis,
          baseRate,
          floorRisePremium,
          facingPremiumDir,
          facingPremiumPrice,
          viewPremiumType,
          viewPremiumPrice,
          carParkingType,
          carParkingPrice,
          corpusFundBasis,
          corpusFundAmount,
          fsiUsed,
          maintenanceDeposit,
          photos,
          offerImages,
          masterPlanImages,
          openSpaceImages,
          towerSiteImages,
          amenityImages,
          documentsList,
          documentsLlmConsent,
          contactName,
          contactPhone,
          contactEmail,
          unitConfigurations,
          specialOfferText,
          specialOfferEndDate,
          specialOfferDesc,
          neighborhoodPoints,
          landscapedGreenArea,
          aboutGreenArea,
          greenAreaImageDesc,
          greenAreaEmail,
          greenAreaSelect,
          greenAreaDate,
          greenAreaStairs,
          indoorAmenities,
          totalBuiltUpArea,
          totalSetbackArea,
          drivewaysArea,
          sustainability,
          outdoorAmenities,
          cyclingInfra,
          safetySecurity,
          statusOwnership,
        })
      );
    } catch {
      /* ignore storage quota errors */
    }
  });

  const isSectionComplete = (subId: string): boolean => {
    const missingSet = new Set(completeness.missing.map((m) => m.section));
    if (subId === 'project') return !missingSet.has('project') && !missingSet.has('project_location');
    if (subId === 'phases') {
      return (
        phases.length > 0 &&
        phases.every((p) => p && String(p.name || '').trim() !== '' && String(p.status || '').trim() !== '')
      );
    }
    if (['scale_density', 'status_ownership', 'blocks', 'pricing', 'media', 'unit_configuration'].includes(subId)) {
      return !missingSet.has(subId);
    }
    if (subId === 'neighborhood') return neighborhoodPoints.length > 0;
    if (subId === 'open_space') return Boolean(landscapedGreenArea || aboutGreenArea || openSpaceImages.length > 0);
    if (subId === 'master_plan_areas') return Boolean(totalBuiltUpArea || totalSetbackArea || drivewaysArea);
    if (subId === 'sustainability') return Boolean(sustainability.solarPower || sustainability.rainwater || sustainability.stp || sustainability.evCharging);
    if (subId === 'outdoor_amenities') return Boolean(outdoorAmenities.centralGreenArea || outdoorAmenities.swimmingPool || outdoorAmenities.clubhouseSqFt);
    if (subId === 'cycling') return Boolean(cyclingInfra.trackLengthMeters || cyclingInfra.dedicatedSeparatedTrack);
    if (subId === 'safety_security') return Boolean(safetySecurity.cctvCoverage || safetySecurity.fireNocStatus || safetySecurity.mannedSecurity24x7);
    if (subId === 'summary') return completeness.complete;
    return false;
  };

  return (
    <div className="min-h-screen bg-[#fcfcfc] text-[#111111] flex flex-col font-sans">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 px-4 py-2.5 rounded-lg bg-[#10261a] text-white text-xs font-semibold shadow-lg border border-[#bfddc9] flex items-center gap-2 animate-bounce">
          <CheckCircle size={15} className="text-[#8bcaa0]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Page Title Header matching Image 1 */}
      <div ref={topActionsRef} className="px-8 pt-6 pb-2 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h1 className="text-xl font-bold font-heading text-[#111111]">
            {savedPropertyId ? `Edit Property: ${projectName || `#${savedPropertyId}`}` : 'Create Property'}
          </h1>
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
              propertyStatus === 'published'
                ? 'bg-emerald-100 text-emerald-800'
                : propertyStatus === 'pending_review'
                ? 'bg-blue-100 text-blue-800'
                : 'bg-amber-100 text-amber-800'
            }`}>
              {propertyStatus === 'published'
                ? 'Live'
                : propertyStatus === 'pending_review'
                ? 'Pending review'
                : propertyStatus === 'rejected'
                ? 'Rejected'
                : propertyStatus === 'suspended'
                ? 'Suspended'
                : 'Draft'}
            </span>
            {propertyStatus === 'published' && hasUnpublishedChanges && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-800">
                Unpublished changes
              </span>
            )}
            <span className="text-[11px] text-slate-500">
              {autosaveStatus === 'saving' && 'Saving...'}
              {autosaveStatus === 'saved' && `Saved at ${savedAtLabel}`}
              {autosaveStatus === 'error' && (
                <button type="button" onClick={() => handleSave(false)} className="text-red-600 underline cursor-pointer">
                  Could not save: retry
                </button>
              )}
            </span>
            <Link
              to={savedPropertyId ? `/properties/${savedPropertyId}` : '/directory'}
              target="_blank"
              className="px-3 py-1.5 rounded-md border border-[#ddd] bg-white text-xs font-semibold text-[#111] hover:bg-[#f7f7f7] flex items-center gap-1.5 transition-colors"
            >
              <Eye size={14} />
              <span>Preview Live Portal</span>
            </Link>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => handleSave(false)}
              className="px-3.5 py-1.5 rounded-md border border-[#10261a] bg-white text-[#10261a] text-xs font-semibold hover:bg-[#f0f7f2] flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Save size={14} />
              <span>Save draft</span>
            </button>
            {propertyStatus === 'published' && hasUnpublishedChanges && (
              <button
                type="button"
                disabled={isSaving}
                onClick={handlePublishChangesNow}
                className={`px-4 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                  highlightPublishUpdate
                    ? 'bg-amber-600 text-white hover:bg-amber-700 ring-4 ring-amber-300 shadow-lg animate-pulse'
                    : 'bg-blue-700 text-white hover:bg-blue-800 shadow-sm'
                }`}
              >
                <CheckCircle size={14} />
                <span>Update &amp; Publish</span>
              </button>
            )}
            {propertyStatus === 'published' && (
              <button
                type="button"
                disabled={isSaving}
                onClick={handleUnpublishClick}
                className="px-3 py-1.5 rounded-md border border-red-300 bg-white text-red-700 text-xs font-semibold hover:bg-red-50 cursor-pointer"
              >
                Unpublish
              </button>
            )}
            {!(propertyStatus === 'published' && hasUnpublishedChanges) && (
              <button
                type="button"
                disabled={isSaving || !completeness.complete || (propertyStatus === 'published' && !hasUnpublishedChanges)}
                title={
                  propertyStatus === 'published' && !hasUnpublishedChanges
                    ? 'Listing is live'
                    : !completeness.complete
                    ? `Missing ${completeness.missing.length} required items`
                    : 'Open summary and publish listing'
                }
                onClick={handlePublishClick}
                className="px-4 py-1.5 rounded-md bg-[#10261a] text-white text-xs font-semibold hover:bg-[#1e6b3a] flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <CheckCircle size={14} />
                <span>
                  {propertyStatus === 'published' && !hasUnpublishedChanges
                    ? 'Published ✓'
                    : 'Publish Listing'}
                </span>
              </button>
            )}
            {!completeness.complete && (
              <button
                type="button"
                onClick={() => {
                  setShowMissingChecklist((v) => !v);
                  if (completeness.missing.length > 0) {
                    navigateToSection(completeness.missing[0].section, completeness.missing[0].field);
                  }
                }}
                className="text-[11px] font-semibold text-amber-800 underline cursor-pointer"
                title={`Missing ${completeness.missing.length} of ${completeness.totalRequired} required items`}
              >
                {completeness.missing.length} missing ({completeness.completedCount}/{completeness.totalRequired})
              </button>
            )}
          </div>
        </div>
        {propertyStatus === 'published' && hasUnpublishedChanges && highlightPublishUpdate && (
          <div className="px-4 py-2 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-center justify-between gap-3" data-testid="update-publish-callout">
            <span>
              <strong>Edits saved as draft.</strong> Your live listing has not been updated yet — click <strong>Update &amp; Publish</strong> above to push these changes to customers.
            </span>
            <button
              type="button"
              disabled={isSaving}
              onClick={handlePublishChangesNow}
              className="px-3 py-1 rounded bg-amber-600 text-white font-semibold hover:bg-amber-700 shrink-0 cursor-pointer"
            >
              Update &amp; Publish now
            </button>
          </div>
        )}
        {conflictLatest && (
          <div className="max-w-full mx-auto px-8 py-2 bg-red-50 border-t border-red-200 flex items-center justify-between gap-3 text-xs text-red-900" data-testid="conflict-warning-banner">
            <span>Conflict detected: this property was modified in another tab (server version {conflictLatest.version}). Autosave is paused until resolved.</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => savedPropertyId && handleSelectProperty(savedPropertyId)}
                className="px-3 py-1 rounded bg-red-700 text-white font-semibold cursor-pointer"
              >
                Load latest values
              </button>
              <button
                type="button"
                onClick={() => setConflictLatest(null)}
                className="px-2.5 py-1 rounded border border-red-300 bg-white text-red-900 font-semibold cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
        {showMissingChecklist && !completeness.complete && (
          <div className="max-w-full mx-auto px-8 py-3 bg-amber-50 border-t border-amber-200 text-xs space-y-1.5" data-testid="missing-publish-checklist">
            <div className="font-semibold text-amber-900">
              Missing before you can publish ({completeness.completedCount}/{completeness.totalRequired} complete):
            </div>
            <div className="flex flex-wrap gap-2">
              {completeness.missing.map((m, idx) => (
                <button
                  key={`${m.section}-${m.field}-${idx}`}
                  type="button"
                  onClick={() => {
                    navigateToSection(m.section, m.field);
                    setShowMissingChecklist(false);
                  }}
                  className="px-2.5 py-1 rounded bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  {m.sectionLabel}: {m.label} →
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ======================================================== */}
      {/* TWO-COLUMN BUILDER DASHBOARD BODY                        */}
      {/* ======================================================== */}
      <div className="flex-1 flex max-w-full overflow-hidden px-8 py-4 gap-6">

        {/* LEFT SIDEBAR: Property Details Navigation */}
        <aside
          className={`bg-white rounded-xl border border-[#dedede] transition-all flex flex-col relative shadow-2xs ${sidebarCollapsed ? 'w-16' : 'w-72'
            }`}
        >
          {/* Header */}
          <div className="p-4 border-b border-[#eee]">
            {!sidebarCollapsed ? (
              <>
                <h3 className="font-semibold text-xs text-[#111111] mb-2">Property Details</h3>
                <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#f7f7f7] border border-[#e6e6e6] text-xs text-[#767676]">
                  <Search size={13} />
                  <input
                    type="text"
                    placeholder="Search"
                    className="bg-transparent border-0 outline-none w-full text-xs"
                  />
                </div>
              </>
            ) : (
              <Building2 size={20} className="mx-auto text-indigo-600" />
            )}
          </div>

          {/* Toggle Button on vertical green divider line matching Image 1 */}
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            className="w-6 h-6 rounded-full bg-amber-400 hover:bg-amber-500 text-white flex items-center justify-center absolute -right-3 top-16 shadow-md z-20 cursor-pointer text-[10px] font-bold"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? '›' : '‹'}
          </button>

          {/* Navigation Accordion Items */}
          <div className="flex-1 overflow-y-auto py-2 text-xs">
            {/* GROUP 1: Project Info 1 */}
            <div className="mb-2">
              <button
                type="button"
                onClick={() => setActiveGroup(activeGroup === 'project_info_1' ? ('' as any) : 'project_info_1')}
                className={`w-full px-3 py-2 flex items-center justify-between text-left font-medium transition-colors cursor-pointer ${activeGroup === 'project_info_1'
                  ? 'border-l-4 border-indigo-600 bg-indigo-50/50 text-indigo-900 font-semibold'
                  : 'text-[#5c5c5c] hover:bg-[#f7f7f7]'
                  }`}
              >
                <div className="flex items-center gap-2 truncate">
                  <Building2 size={16} className="text-indigo-600 flex-shrink-0" />
                  {!sidebarCollapsed && <span>Project Info 1</span>}
                </div>
                {!sidebarCollapsed && (
                  activeGroup === 'project_info_1' ? <ChevronDown size={14} /> : <ChevronRight size={14} />
                )}
              </button>

              {!sidebarCollapsed && activeGroup === 'project_info_1' && (
                <div className="pl-8 pr-3 py-1 space-y-1">
                  {[
                    { id: 'project', label: 'Project' },
                    { id: 'scale_density', label: 'Scale & Density' },
                    { id: 'status_ownership', label: 'Project Status & Ownership' },
                    { id: 'phases', label: 'Phases' },
                    { id: 'blocks', label: 'Blocks' },
                    { id: 'pricing', label: 'Pricing' },
                    { id: 'media', label: 'Media' },
                    { id: 'contact', label: 'Contact' },
                    { id: 'documents', label: 'Documents' },
                    { id: 'neighborhood', label: 'Surroundings/Walkability' },
                    { id: 'summary', label: '📊 View Summary' },
                    ...activeSchemaSections
                      .filter((s) => !s.is_system && s.is_active && (s.group_name || 'project_info_1') === 'project_info_1')
                      .map((s) => ({ id: s.section_key, label: s.title })),
                  ].map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setActiveSubItem(sub.id)}
                      className={`w-full text-left py-1.5 px-2 rounded-md flex items-center justify-between text-xs transition-colors cursor-pointer ${activeSubItem === sub.id
                        ? 'bg-indigo-50 text-indigo-700 font-semibold'
                        : 'text-[#5c5c5c] hover:text-[#111111] hover:bg-[#f7f7f7]'
                        }`}
                    >
                      <span className="truncate">{sub.label}</span>
                      <span className="flex items-center gap-1 shrink-0">
                        {isSectionComplete(sub.id) && (
                          <CheckCircle size={13} className="text-emerald-600" aria-label={`${sub.label} complete`} />
                        )}
                        {activeSubItem === sub.id && (
                          <span className="w-1.5 h-1.5 rounded-full bg-indigo-600"></span>
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* GROUP 2: Project Info 2 */}
            <div className="mb-2">
              <button
                type="button"
                onClick={() => setActiveGroup(activeGroup === 'project_info_2' ? ('' as any) : 'project_info_2')}
                className={`w-full px-3 py-2 flex items-center justify-between text-left font-medium transition-colors cursor-pointer ${activeGroup === 'project_info_2'
                  ? 'border-l-4 border-indigo-600 bg-indigo-50/50 text-indigo-900 font-semibold'
                  : 'text-[#5c5c5c] hover:bg-[#f7f7f7]'
                  }`}
              >
                <div className="flex items-center gap-2 truncate">
                  <Layers size={16} className="text-indigo-600 flex-shrink-0" />
                  {!sidebarCollapsed && <span>Project Info 2</span>}
                </div>
                {!sidebarCollapsed && (
                  activeGroup === 'project_info_2' ? <ChevronDown size={14} /> : <ChevronRight size={14} />
                )}
              </button>

              {!sidebarCollapsed && activeGroup === 'project_info_2' && (
                <div className="pl-8 pr-3 py-1 space-y-1">
                  {[
                    { id: 'open_space', label: 'Open Space & Landscaping' },
                    { id: 'indoor_amenities', label: 'Indoor Amenities' },
                    { id: 'master_plan_areas', label: 'Areas from Master Plan' },
                    { id: 'sustainability', label: 'Sustainability & Smart Infrastructure' },
                    { id: 'outdoor_amenities', label: 'Outdoor Amenities' },
                    { id: 'cycling', label: 'Cycling Infrastructure' },
                    { id: 'safety_security', label: 'Safety & Security Features' },
                    ...activeSchemaSections
                      .filter((s) => !s.is_system && s.is_active && s.group_name === 'project_info_2')
                      .map((s) => ({ id: s.section_key, label: s.title })),
                  ].map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setActiveSubItem(sub.id)}
                      className={`w-full text-left py-1.5 px-2 rounded-md flex items-center justify-between text-xs transition-colors cursor-pointer ${activeSubItem === sub.id
                        ? 'bg-indigo-50 text-indigo-700 font-semibold'
                        : 'text-[#5c5c5c] hover:text-[#111111] hover:bg-[#f7f7f7]'
                        }`}
                    >
                      <span className="truncate">{sub.label}</span>
                      <span className="flex items-center gap-1 shrink-0">
                        {isSectionComplete(sub.id) && (
                          <CheckCircle size={13} className="text-emerald-600" aria-label={`${sub.label} complete`} />
                        )}
                        {activeSubItem === sub.id && (
                          <span className="w-1.5 h-1.5 rounded-full bg-indigo-600"></span>
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* GROUP 3: Unit Level Info */}
            <div className="mb-2">
              <button
                type="button"
                onClick={() => setActiveGroup(activeGroup === 'unit_level_info' ? ('' as any) : 'unit_level_info')}
                className={`w-full px-3 py-2 flex items-center justify-between text-left font-medium transition-colors cursor-pointer ${activeGroup === 'unit_level_info'
                  ? 'border-l-4 border-indigo-600 bg-indigo-50/50 text-indigo-900 font-semibold'
                  : 'text-[#5c5c5c] hover:bg-[#f7f7f7]'
                  }`}
              >
                <div className="flex items-center gap-2 truncate">
                  <Home size={16} className="text-indigo-600 flex-shrink-0" />
                  {!sidebarCollapsed && <span>Unit Level Info</span>}
                </div>
                {!sidebarCollapsed && (
                  activeGroup === 'unit_level_info' ? <ChevronDown size={14} /> : <ChevronRight size={14} />
                )}
              </button>

              {!sidebarCollapsed && activeGroup === 'unit_level_info' && (
                <div className="pl-8 pr-3 py-1 space-y-1">
                  <button
                    type="button"
                    onClick={() => setActiveSubItem('unit_configuration')}
                    className={`w-full text-left py-1.5 px-2 rounded-md flex items-center justify-between text-xs transition-colors cursor-pointer ${activeSubItem === 'unit_configuration'
                      ? 'bg-indigo-50 text-indigo-700 font-semibold'
                      : 'text-[#5c5c5c] hover:text-[#111111] hover:bg-[#f7f7f7]'
                      }`}
                  >
                    <span className="truncate">Unit Configuration</span>
                    {activeSubItem === 'unit_configuration' && (
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-600"></span>
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* MODULE: Props Listed */}
            <div className="mb-2 pt-2 border-t border-[#eee]">
              <button
                type="button"
                onClick={() => {
                  setActiveGroup('sales_reps');
                  setActiveSubItem('props_listed');
                }}
                className={`w-full px-3 py-2 flex items-center justify-between text-left font-medium transition-colors cursor-pointer ${activeSubItem === 'props_listed'
                  ? 'border-l-4 border-indigo-600 bg-indigo-50/50 text-indigo-900 font-semibold'
                  : 'text-[#5c5c5c] hover:bg-[#f7f7f7]'
                  }`}
              >
                <div className="flex items-center gap-2 truncate">
                  <Layers size={16} className="text-indigo-600 flex-shrink-0" />
                  {!sidebarCollapsed && <span>Props Listed</span>}
                </div>
                {!sidebarCollapsed && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                    {existingProperties.length}
                  </span>
                )}
              </button>
            </div>
          </div>
        </aside>

        {/* ======================================================== */}
        {/* RIGHT MAIN WORKSPACE: FORM FIELDS MATCHING IMAGES        */}
        {/* ======================================================== */}
        <main className="flex-1 bg-white rounded-xl border border-[#dedede] p-6 overflow-y-auto shadow-2xs">

          {/* -------------------------------------------------------- */}
          {/* 0. PROPS LISTED (Cards of all existing properties)       */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'props_listed' && (
            <div className="space-y-6 max-w-5xl">
              <div className="flex items-center justify-between border-b border-[#eee] pb-4 flex-wrap gap-2">
                <div>
                  <h2 className="text-base font-bold font-heading text-[#111111]">Props Listed</h2>
                  <p className="text-xs text-[#767676]">Select any property card below to edit its details and regenerate AI analysis.</p>
                </div>
                <button
                  type="button"
                  onClick={handleNewProperty}
                  className="px-4 py-2 rounded-lg bg-[#10261a] hover:bg-[#1e6b3a] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus size={14} />
                  <span>+ New Property</span>
                </button>
              </div>

              {existingProperties.length === 0 ? (
                <div className="p-8 rounded-xl border border-dashed border-[#ddd] text-center text-xs text-[#666]">
                  No properties saved yet. Click <strong>+ New Property</strong> to create your first listing.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {existingProperties.map((p) => (
                    <div
                      key={p.id}
                      className={`p-4 rounded-xl border bg-[#fcfcfc] flex flex-col justify-between gap-3 transition-all ${savedPropertyId === p.id
                        ? 'border-indigo-500 ring-2 ring-indigo-100'
                        : 'border-[#dedede] hover:border-indigo-300'
                        }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono text-[#666]">ID #{p.id}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${p.status === 'published'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                              }`}
                          >
                            {p.status || 'draft'}
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-[#111111] line-clamp-1">{p.name}</h3>
                        <p className="text-xs text-[#5c5c5c] line-clamp-1">
                          {[p.locality, p.city].filter(Boolean).join(', ') || 'Location not set'}
                        </p>
                        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#eee] text-[11px] text-[#555]">
                          <div>
                            <span className="text-[#888] block">Price</span>
                            <span className="font-semibold text-[#111]">{p.asking_price || '—'}</span>
                          </div>
                          <div>
                            <span className="text-[#888] block">Area</span>
                            <span className="font-semibold text-[#111]">
                              {p.area ? `${p.area} ${p.area_unit || 'sq ft'}` : '—'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[#888] block">Units</span>
                            <span className="font-semibold text-[#111]">{p.unit_count ?? '—'}</span>
                          </div>
                          <div>
                            <span className="text-[#888] block">Possession</span>
                            <span className="font-semibold text-[#111]">{p.possession_date || '—'}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-2 border-t border-[#eee]">
                        <button
                          type="button"
                          onClick={() => handleSelectProperty(p.id)}
                          className="flex-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Edit Property
                        </button>
                        <Link
                          to={`/properties/${p.id}`}
                          target="_blank"
                          className="px-3 py-1.5 rounded-lg border border-[#ddd] bg-white hover:bg-[#f7f7f7] text-xs font-semibold text-[#111]"
                        >
                          Preview
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 1. PROJECT (Images 1 & 2)                                */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'project' && (
            <div className="space-y-6 max-w-4xl">
              <div>
                <h2 className="text-base font-bold font-heading text-[#111111]">Project Info</h2>
              </div>

              {renderSchemaSystemFields(
                'project',
                [
                  { field_key: 'name', label: 'Project Name', field_type: 'text', is_required: true, placeholder: 'e.g., Sunshine Residency' },
                  { field_key: 'builder', label: 'Builder / Developer Name', field_type: 'text', is_required: true, placeholder: 'e.g., Horizon Developers' },
                  { field_key: 'rera_number', label: 'RERA Approve No', field_type: 'text', is_required: false, placeholder: 'e.g., 1234' },
                  {
                    field_key: 'property_type',
                    label: 'Project Type',
                    field_type: 'select',
                    is_required: true,
                    options: [
                      'Apartments (APT)',
                      'Villa (VIL)',
                      'Plotted Development (PLT)',
                      'Commercial/Office (COM)',
                      'Retail/Mall (RET)',
                      'Mixed Use (MIX)',
                      'Senior/Assisted Living (SEN)',
                      'Co-living/Serviced Apartments (COL)',
                    ],
                  },
                  { field_key: 'usp', label: 'Project USP', field_type: 'textarea', is_required: false, placeholder: 'Enter project USP...' },
                  { field_key: 'overview', label: 'Project Overview', field_type: 'textarea', is_required: false, placeholder: 'Enter project overview...' },
                ],
                {
                  name: projectName,
                  builder: builderName,
                  rera_number: reraNo,
                  property_type: projectType,
                  usp: projectUSP,
                  overview: projectOverview,
                },
                (key, val) => {
                  setIsDirty(true);
                  if (key === 'name') setProjectName(String(val));
                  else if (key === 'builder') setBuilderName(String(val));
                  else if (key === 'rera_number') setReraNo(String(val));
                  else if (key === 'property_type') setProjectType(String(val));
                  else if (key === 'usp') setProjectUSP(String(val));
                  else if (key === 'overview') setProjectOverview(String(val));
                },
                'schema-driven-project'
              )}

              {/* Location Section matching Image 2 */}
              <div className="pt-4 border-t border-[#eee]">
                <h3 className="text-sm font-bold text-[#111111] mb-4">Project Location</h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">
                      City *
                    </label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Enter city (e.g. Hyderabad, Visakhapatnam)"
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs focus:outline-none focus:border-indigo-600 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">
                      Area *
                    </label>
                    <input
                      type="text"
                      value={area}
                      onChange={(e) => setArea(e.target.value)}
                      placeholder="Enter area / locality (e.g. Kapuluppada, Kokapet)"
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs focus:outline-none focus:border-indigo-600 bg-white"
                    />
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">
                      Address *
                    </label>
                    <textarea
                      rows={2}
                      value={address}
                      onChange={(e) => { setAddress(e.target.value); setIsDirty(true); }}
                      placeholder="Full address"
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs focus:outline-none focus:border-indigo-600"
                    />
                  </div>

                  <LocationPicker
                    label="Project Location on Map *"
                    value={{
                      latitude: latitude ? parseFloat(latitude) : null,
                      longitude: longitude ? parseFloat(longitude) : null,
                      address: address || [area, city].filter(Boolean).join(', '),
                      city,
                      locality: area,
                    }}
                    onChange={(loc) => {
                      setLatitude(loc.latitude != null ? String(loc.latitude) : '');
                      setLongitude(loc.longitude != null ? String(loc.longitude) : '');
                      if (loc.address) setAddress(loc.address);
                      if (loc.city && !city) setCity(loc.city);
                      if (loc.locality && !area) setArea(loc.locality);
                      setIsDirty(true);
                    }}
                    showDistanceRings={true}
                  />
                </div>
              </div>

              <div className="flex justify-end pt-4">
                <button
                  type="button"
                  onClick={handleSave}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save</span>
                </button>
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 2. SCALE & DENSITY (Image 3)                             */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'scale_density' && (
            <div className="space-y-6 max-w-4xl">
              <div>
                <h2 className="text-base font-bold font-heading text-[#111111]">Scale &amp; Density</h2>
              </div>

              {renderSchemaSystemFields(
                'scale_density',
                [
                  { field_key: 'acreage', label: 'Project Size In Acres', field_type: 'area', is_required: true, placeholder: 'e.g., 5' },
                  { field_key: 'unit_count', label: 'No. Of Units/Plots', field_type: 'number', is_required: true, placeholder: 'e.g., 100' },
                  { field_key: 'approach_road_width', label: 'Approach Route to Project', field_type: 'text', is_required: false, placeholder: 'e.g., 40 feet' },
                ],
                {
                  acreage: projectSizeAcres,
                  unit_count: noOfUnits,
                  approach_road_width: approachRoadWidth,
                },
                (key, val) => {
                  setIsDirty(true);
                  if (key === 'acreage') setProjectSizeAcres(String(val));
                  else if (key === 'unit_count') setNoOfUnits(String(val));
                  else if (key === 'approach_road_width') setApproachRoadWidth(String(val));
                },
                'schema-driven-scale-density'
              )}

              <div className="flex justify-end pt-4">
                <button
                  type="button"
                  onClick={handleSave}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save</span>
                </button>
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 2B. PROJECT STATUS & OWNERSHIP + FILES AREA              */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'status_ownership' && (
            <div className="space-y-6 max-w-4xl">
              <div className="flex items-center justify-between border-b border-[#eee] pb-4">
                <div>
                  <h2 className="text-base font-bold font-heading text-[#111111]">Project Status &amp; Ownership</h2>
                  <p className="text-xs text-[#767676]">Enter construction stage, land ownership, RERA/approval details, and upload supporting documents.</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleSave(false)}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save Status &amp; Files</span>
                </button>
              </div>

              {renderSchemaSystemFields(
                'status_ownership',
                [
                  {
                    field_key: 'construction_status',
                    label: 'Project Status',
                    field_type: 'select',
                    is_required: true,
                    options: ['Under Construction', 'Ready to Move', 'Pre-Launch', 'Completed'],
                  },
                  {
                    field_key: 'ownership_type',
                    label: 'Ownership Type',
                    field_type: 'select',
                    is_required: false,
                    options: ['Freehold', 'Leasehold', 'Co-op', 'Joint Development'],
                  },
                  { field_key: 'possession_date', label: 'Possession Date', field_type: 'text', is_required: true, placeholder: 'e.g. Dec 2027' },
                  { field_key: 'rera_registration_date', label: 'RERA Registration Date', field_type: 'date', is_required: false, placeholder: 'e.g. 2024-06-15' },
                  { field_key: 'land_title_status', label: 'Land Title Status', field_type: 'text', is_required: false, placeholder: 'e.g. Clear Freehold Title' },
                  { field_key: 'approving_authority', label: 'Approving Authority', field_type: 'text', is_required: false, placeholder: 'e.g. HMDA / GHMC / RERA' },
                ],
                {
                  construction_status: statusOwnership.constructionStatus,
                  ownership_type: statusOwnership.ownershipType,
                  possession_date: statusOwnership.possessionDate,
                  rera_registration_date: statusOwnership.reraRegistrationDate,
                  land_title_status: statusOwnership.landTitleStatus,
                  approving_authority: statusOwnership.approvingAuthority,
                },
                (key, val) => {
                  setIsDirty(true);
                  if (key === 'construction_status') setStatusOwnership((prev) => ({ ...prev, constructionStatus: String(val) }));
                  else if (key === 'ownership_type') setStatusOwnership((prev) => ({ ...prev, ownershipType: String(val) }));
                  else if (key === 'possession_date') setStatusOwnership((prev) => ({ ...prev, possessionDate: String(val) }));
                  else if (key === 'rera_registration_date') setStatusOwnership((prev) => ({ ...prev, reraRegistrationDate: String(val) }));
                  else if (key === 'land_title_status') setStatusOwnership((prev) => ({ ...prev, landTitleStatus: String(val) }));
                  else if (key === 'approving_authority') setStatusOwnership((prev) => ({ ...prev, approvingAuthority: String(val) }));
                },
                'schema-driven-status-ownership'
              )}

              {/* Files & Documents Upload Area */}
              <div className="p-4 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/40 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-[#111111]">Ownership &amp; Approval Documents (Files Area)</h3>
                    <p className="text-[11px] text-[#666]">Attach RERA certificate, sanctioned building plan, title deed, encumbrance certificate, or brochure.</p>
                    <label className="mt-1.5 inline-flex items-center gap-2 text-[11px] text-[#333] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={documentsLlmConsent}
                        onChange={(e) => setDocumentsLlmConsent(e.target.checked)}
                      />
                      <span>Allow AI text extraction on this document (off by default; local OCR only unless checked)</span>
                    </label>
                  </div>
                  <label className="px-3.5 py-2 rounded-lg bg-[#10261a] hover:bg-[#1e6b3a] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
                    <Upload size={14} />
                    <span>Upload Files</span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                      className="hidden"
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        if (files.length === 0) return;
                        const added = files.map((f) => ({
                          name: f.name,
                          category: 'Builder Document',
                          sizeKb: Math.max(1, Math.round(f.size / 1024)),
                          uploadedAt: new Date().toISOString().slice(0, 10),
                          llmConsent: documentsLlmConsent,
                        }));
                        setStatusOwnership((prev) => ({
                          ...prev,
                          documents: [...prev.documents, ...added],
                        }));
                        showToast(`Attached ${added.length} file(s)`);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                {statusOwnership.documents.length > 0 ? (
                  <ul className="space-y-2">
                    {statusOwnership.documents.map((doc, idx) => (
                      <li key={`${doc.name}-${idx}`} className="flex items-center justify-between p-2.5 rounded-lg bg-white border border-[#dedede] text-xs">
                        <div>
                          <span className="font-semibold text-[#111]">{doc.name}</span>
                          <span className="text-[11px] text-[#666] ml-2">
                            {doc.sizeKb ? `${doc.sizeKb} KB · ` : ''}{doc.uploadedAt}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setStatusOwnership((prev) => ({
                              ...prev,
                              documents: prev.documents.filter((_, i) => i !== idx),
                            }))
                          }
                          className="text-rose-600 hover:text-rose-800 p-1 cursor-pointer"
                          title="Remove file"
                        >
                          <Trash2 size={14} />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-[#767676]">No files uploaded yet.</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1 text-[#333]">Ownership &amp; Legal Notes</label>
                <textarea
                  rows={3}
                  value={statusOwnership.notes}
                  onChange={(e) => setStatusOwnership({ ...statusOwnership, notes: e.target.value })}
                  placeholder="Any additional notes on JDA share, bank loan approvals, or phase-wise occupancy..."
                  className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                />
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 3. PHASES (Images 4 & 5)                                 */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'phases' && (
            <div className="space-y-6 max-w-4xl">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold font-heading text-[#111111]">Project Phases</h2>
                  <p className="text-xs text-[#767676]">Manage project phases and their details</p>
                </div>
                <button
                  type="button"
                  onClick={handleAddPhase}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Plus size={14} />
                  <span>+ Add Phase</span>
                </button>
              </div>

              {phases.map((phase) => (
                <div key={phase.id} className="p-5 rounded-xl border border-[#dedede] bg-white space-y-4 shadow-2xs">
                  <div className="flex items-center justify-between pb-3 border-b border-[#eee]">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-[#111111]">{phase.name}</span>
                      <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                        ● active Phase {phase.id}
                      </span>
                    </div>
                    {phases.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setPhases(phases.filter(p => p.id !== phase.id))}
                        className="text-red-500 hover:text-red-700 p-1"
                        title="Delete phase"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      {(() => {
                        const m = getCompositeSubFieldMeta('phases', 'phases', 'name', 'Phase Name', true);
                        return (
                          <label className="block text-xs font-semibold mb-1 text-[#333]">
                            {m.label}{m.required ? ' *' : ''}
                          </label>
                        );
                      })()}
                      <input
                        type="text"
                        value={phase.name ?? ''}
                        onChange={(e) => {
                          setPhases(phases.map(p => p.id === phase.id ? { ...p, name: e.target.value } : p));
                          setIsDirty(true);
                        }}
                        className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1 text-[#333]">
                        Phase Size (Acres)
                      </label>
                      <input
                        type="text"
                        value={phase.sizeAcres ?? ''}
                        onChange={(e) => {
                          setPhases(phases.map(p => p.id === phase.id ? { ...p, sizeAcres: e.target.value } : p));
                          setIsDirty(true);
                        }}
                        placeholder="e.g., 12.5"
                        className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1 text-[#333]">
                        RERA No *
                      </label>
                      <input
                        type="text"
                        value={phase.reraNo ?? ''}
                        onChange={(e) => {
                          setPhases(phases.map(p => p.id === phase.id ? { ...p, reraNo: e.target.value } : p));
                          setIsDirty(true);
                        }}
                        placeholder="1234"
                        className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1 text-[#333]">
                        Phase Status *
                      </label>
                      <select
                        value={phase.phaseStatus || 'Upcoming'}
                        onChange={(e) => {
                          setPhases(phases.map(p => p.id === phase.id ? { ...p, phaseStatus: e.target.value } : p));
                          setIsDirty(true);
                        }}
                        className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs bg-white"
                      >
                        <option>Active</option>
                        <option>Upcoming</option>
                        <option>Completed</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1 text-[#333]">
                        Tentative Start Date
                      </label>
                      <input
                        type="date"
                        value={phase.startDate ?? ''}
                        onChange={(e) => {
                          setPhases(phases.map(p => p.id === phase.id ? { ...p, startDate: e.target.value } : p));
                          setIsDirty(true);
                        }}
                        className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1 text-[#333]">
                        Tentative Possession Date
                      </label>
                      <input
                        type="date"
                        value={phase.possessionDate ?? ''}
                        onChange={(e) => {
                          setPhases(phases.map(p => p.id === phase.id ? { ...p, possessionDate: e.target.value } : p));
                          setIsDirty(true);
                        }}
                        className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold mb-2 text-[#333]">
                      Sales Status *
                    </label>
                    <div className="flex items-center gap-6 text-xs flex-wrap">
                      {['Open for Sales', 'Not Yet Open for Sales', 'Almost Sold', 'Sold'].map((status) => (
                        <label key={status} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name={`sales_status_${phase.id}`}
                            checked={phase.salesStatus === status}
                            onChange={() => {
                              setPhases(phases.map(p => p.id === phase.id ? { ...p, salesStatus: status } : p));
                              setIsDirty(true);
                            }}
                          />
                          <span>{status}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">
                      Additional Notes
                    </label>
                    <textarea
                      rows={2}
                      value={phase.notes ?? ''}
                      onChange={(e) => {
                        setPhases(phases.map(p => p.id === phase.id ? { ...p, notes: e.target.value } : p));
                        setIsDirty(true);
                      }}
                      placeholder="Any additional notes..."
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                    />
                  </div>
                </div>
              ))}

              <div className="flex justify-end pt-4">
                <button
                  type="button"
                  onClick={handleSave}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save All Phases</span>
                </button>
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 4. BLOCKS (Images 6 & 7)                                 */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'blocks' && (
            <div className="space-y-6 max-w-4xl">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold font-heading text-[#111111]">Project Blocks</h2>
                  <p className="text-xs text-[#767676]">Manage project blocks and their configurations</p>
                </div>
                <button
                  type="button"
                  onClick={handleAddBlock}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Plus size={14} />
                  <span>+ Add Block</span>
                </button>
              </div>

              {blocks.map((block) => (
                <div key={block.id} className="p-5 rounded-xl border border-[#dedede] bg-white space-y-4 shadow-2xs">
                  <div className="flex items-center justify-between pb-3 border-b border-[#eee]">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-[#111111]">{block.name || `Block ${block.id}`}</span>
                      {Number(block.floors) > 0 && Number(block.unitsPerFloor) > 0 ? (
                        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                          ✓ complete Block {block.id}
                        </span>
                      ) : (
                        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                          Incomplete
                        </span>
                      )}
                    </div>
                    {blocks.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setBlocks(blocks.filter(b => b.id !== block.id))}
                        className="text-red-500 hover:text-red-700 p-1"
                        title="Delete block"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-semibold mb-1 text-[#333]">
                        Phase *
                      </label>
                      <select
                        value={block.phase || 'Phase 1'}
                        onChange={(e) => setBlocks(blocks.map(b => b.id === block.id ? { ...b, phase: e.target.value } : b))}
                        className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs bg-white"
                      >
                        <option>Phase 1</option>
                      </select>
                    </div>
                    <div>
                      {(() => {
                        const m = getCompositeSubFieldMeta('blocks', 'blocks', 'name', 'Block Name', true);
                        return (
                          <label className="block text-xs font-semibold mb-1 text-[#333]">
                            {m.label}{m.required ? ' *' : ''}
                          </label>
                        );
                      })()}
                      <input
                        type="text"
                        value={block.name ?? ''}
                        onChange={(e) => setBlocks(blocks.map(b => b.id === block.id ? { ...b, name: e.target.value } : b))}
                        placeholder="e.g., Tower A"
                        className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                      />
                    </div>
                    <div>
                      {(() => {
                        const m = getCompositeSubFieldMeta('blocks', 'blocks', 'floors', 'Floor Count', true);
                        return (
                          <label className="block text-xs font-semibold mb-1 text-[#333]">
                            {m.label}{m.required ? ' *' : ''}
                          </label>
                        );
                      })()}
                      <input
                        type="number"
                        value={block.floors ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          const f = val === '' ? '' : (parseInt(val, 10) || 0);
                          setBlocks(blocks.map(b => b.id === block.id ? { ...b, floors: f } : b));
                        }}
                        placeholder="e.g., 24"
                        className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                      />
                    </div>
                    <div>
                      {(() => {
                        const m = getCompositeSubFieldMeta('blocks', 'blocks', 'unitsPerFloor', 'Units per Floor', true);
                        return (
                          <label className="block text-xs font-semibold mb-1 text-[#333]">
                            {m.label}{m.required ? ' *' : ''}
                          </label>
                        );
                      })()}
                      <input
                        type="number"
                        value={block.unitsPerFloor ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          const u = val === '' ? '' : (parseInt(val, 10) || 0);
                          setBlocks(blocks.map(b => b.id === block.id ? { ...b, unitsPerFloor: u } : b));
                        }}
                        placeholder="e.g., 8"
                        className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1 text-[#333]">
                        Total Units (auto-calculated)
                      </label>
                      <input
                        type="text"
                        readOnly
                        value={(Number(block.floors) || 0) * (Number(block.unitsPerFloor) || 0)}
                        className="w-full p-2.5 rounded-lg border border-[#eee] bg-[#f7f7f7] text-xs font-bold text-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1 text-[#333]">
                        Passenger Lifts
                      </label>
                      <input
                        type="number"
                        value={block.passengerLifts ?? ''}
                        onChange={(e) => setBlocks(blocks.map(b => b.id === block.id ? { ...b, passengerLifts: e.target.value } : b))}
                        placeholder="e.g., 2"
                        className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1 text-[#333]">
                        Service Lifts
                      </label>
                      <input
                        type="number"
                        value={block.serviceLifts ?? ''}
                        onChange={(e) => setBlocks(blocks.map(b => b.id === block.id ? { ...b, serviceLifts: e.target.value } : b))}
                        placeholder="e.g., 1"
                        className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold mb-1 text-[#333]">
                        Refuge Area – Which Floor?
                      </label>
                      <input
                        type="text"
                        value={block.refugeFloor ?? ''}
                        onChange={(e) => setBlocks(blocks.map(b => b.id === block.id ? { ...b, refugeFloor: e.target.value } : b))}
                        placeholder="e.g., 10, F10, L10"
                        className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-6 pt-2 text-xs flex-wrap">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(block.visitorParking)}
                        onChange={(e) => setBlocks(blocks.map(b => b.id === block.id ? { ...b, visitorParking: e.target.checked } : b))}
                      />
                      <span>Visitor Parking for this Block</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(block.podiumUnderneath)}
                        onChange={(e) => setBlocks(blocks.map(b => b.id === block.id ? { ...b, podiumUnderneath: e.target.checked } : b))}
                      />
                      <span>Basement / Podium Underneath</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(block.terrace)}
                        onChange={(e) => setBlocks(blocks.map(b => b.id === block.id ? { ...b, terrace: e.target.checked } : b))}
                      />
                      <span>Terrace Access</span>
                    </label>
                  </div>

                  <div className="p-3 bg-[#f7f7f7] rounded-lg text-xs text-[#5c5c5c]">
                    Summary: <strong>{block.name || `Block ${block.id}`}</strong> · {Number(block.floors) || 0} floors · {(Number(block.floors) || 0) * (Number(block.unitsPerFloor) || 0)} total units
                  </div>
                </div>
              ))}

              <div className="flex items-center justify-between pt-4 border-t border-[#eee]">
                <span className="text-xs text-emerald-600 font-medium">All blocks saved</span>
                <button
                  type="button"
                  onClick={handleSave}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save All Blocks</span>
                </button>
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 5. PRICING (Image 8)                                     */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'pricing' && (
            <div className="space-y-6 max-w-4xl">
              <div>
                <h2 className="text-base font-bold font-heading text-[#111111]">Pricing</h2>
              </div>

              {renderSchemaSystemFields(
                'pricing',
                [
                  { field_key: 'pricing_basis', label: 'Pricing Basis (Area Type)', field_type: 'select', is_required: true, options: ['Super Built-up Area', 'Carpet Area'] },
                  { field_key: 'base_rate', label: 'Base Rate (₹ / sq ft)', field_type: 'number', is_required: true, placeholder: 'e.g., 6500' },
                  { field_key: 'floor_rise', label: 'Floor Rise Premium', field_type: 'number', is_required: false, placeholder: 'Currency per sqft per floor' },
                  { field_key: 'facing_premium_dir', label: 'Facing Premium Direction', field_type: 'text', is_required: false, placeholder: 'Direction e.g., North-East' },
                  { field_key: 'facing_premium_price', label: 'Area in Facing Premium Price', field_type: 'number', is_required: false, placeholder: '₹ / sq ft' },
                  { field_key: 'view_premium_type', label: 'View Premium Type', field_type: 'text', is_required: false, placeholder: 'Type e.g., Pool View' },
                  { field_key: 'view_premium_price', label: 'View Premium Price', field_type: 'number', is_required: false, placeholder: '₹ / sq ft' },
                  { field_key: 'car_parking_type', label: 'Car Parking Type', field_type: 'text', is_required: false, placeholder: 'Type e.g., Covered' },
                  { field_key: 'car_parking_price', label: 'Car Parking Price', field_type: 'number', is_required: false, placeholder: 'Price' },
                  { field_key: 'corpus_fund_basis', label: 'Corpus Fund Basis', field_type: 'select', is_required: false, options: ['lumpsum', 'persft'] },
                  { field_key: 'corpus_fund_amount', label: 'Corpus Fund per Sq Ft Amount', field_type: 'number', is_required: false, placeholder: 'Amount' },
                  { field_key: 'fsi_used', label: 'FSI Used', field_type: 'text', is_required: false, placeholder: 'Ratio used + permissible maximum' },
                  { field_key: 'maintenance_deposit', label: 'Maintenance / Maintenance Deposit', field_type: 'text', is_required: false, placeholder: 'Type e.g., ₹3.5 / sq ft' },
                ],
                {
                  pricing_basis: pricingBasis,
                  base_rate: baseRate,
                  floor_rise: floorRisePremium,
                  facing_premium_dir: facingPremiumDir,
                  facing_premium_price: facingPremiumPrice,
                  view_premium_type: viewPremiumType,
                  view_premium_price: viewPremiumPrice,
                  car_parking_type: carParkingType,
                  car_parking_price: carParkingPrice,
                  corpus_fund_basis: corpusFundBasis,
                  corpus_fund_amount: corpusFundAmount,
                  fsi_used: fsiUsed,
                  maintenance_deposit: maintenanceDeposit,
                },
                (key, val) => {
                  setIsDirty(true);
                  if (key === 'pricing_basis') setPricingBasis(String(val));
                  else if (key === 'base_rate') setBaseRate(String(val));
                  else if (key === 'floor_rise') setFloorRisePremium(String(val));
                  else if (key === 'facing_premium_dir') setFacingPremiumDir(String(val));
                  else if (key === 'facing_premium_price') setFacingPremiumPrice(String(val));
                  else if (key === 'view_premium_type') setViewPremiumType(String(val));
                  else if (key === 'view_premium_price') setViewPremiumPrice(String(val));
                  else if (key === 'car_parking_type') setCarParkingType(String(val));
                  else if (key === 'car_parking_price') setCarParkingPrice(String(val));
                  else if (key === 'corpus_fund_basis') setCorpusFundBasis((String(val) === 'persft' ? 'persft' : 'lumpsum'));
                  else if (key === 'corpus_fund_amount') setCorpusFundAmount(String(val));
                  else if (key === 'fsi_used') setFsiUsed(String(val));
                  else if (key === 'maintenance_deposit') setMaintenanceDeposit(String(val));
                },
                'schema-driven-pricing'
              )}

              <div className="flex justify-end pt-4">
                <button
                  type="button"
                  onClick={handleSave}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save</span>
                </button>
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 6. MEDIA & SPECIAL OFFER (Image 9)                       */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'media' && (
            <div className="space-y-6 max-w-4xl">
              <div>
                <h2 className="text-base font-bold font-heading text-[#111111]">Special Offer</h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="md:col-span-2 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Offer Text</label>
                    <input
                      type="text"
                      value={specialOfferText}
                      onChange={(e) => setSpecialOfferText(e.target.value)}
                      placeholder="e.g. Early bird offer"
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Offer End Date</label>
                    <input
                      type="date"
                      value={specialOfferEndDate}
                      onChange={(e) => setSpecialOfferEndDate(e.target.value)}
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Image Description</label>
                    <input
                      type="text"
                      value={specialOfferDesc}
                      onChange={(e) => setSpecialOfferDesc(e.target.value)}
                      placeholder="e.g. Render image of project"
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                    />
                  </div>
                </div>

                <div>
                  <MediaUploader
                    label="Special Offer Image"
                    accept="image"
                    multiple={false}
                    items={offerImages}
                    onChange={(next) => { setOfferImages(next); setIsDirty(true); }}
                    emptyText="Upload a photo for this offer"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-[#eee] space-y-5">
                <MediaUploader
                  label="Project Gallery & Cover Photos *"
                  accept="image"
                  multiple={true}
                  allowCover={true}
                  items={photos}
                  onChange={(next) => { setPhotos(next); setIsDirty(true); }}
                  emptyText="Upload a photo (cover and gallery)"
                />
                <MediaUploader
                  label="Master Plan Image"
                  accept="image"
                  multiple={true}
                  items={masterPlanImages}
                  onChange={(next) => { setMasterPlanImages(next); setIsDirty(true); }}
                  emptyText="Upload master plan"
                />
                <MediaUploader
                  label="Tower & Site Photos"
                  accept="image"
                  multiple={true}
                  items={towerSiteImages}
                  onChange={(next) => { setTowerSiteImages(next); setIsDirty(true); }}
                  emptyText="Upload tower or site photos"
                />
                <MediaUploader
                  label="Amenity Photos"
                  accept="image"
                  multiple={true}
                  items={amenityImages}
                  onChange={(next) => { setAmenityImages(next); setIsDirty(true); }}
                  emptyText="Upload amenity photos"
                />
                <MediaUploader
                  label="Brochure & Other Documents (PDF)"
                  accept="pdf"
                  multiple={true}
                  items={documentsList}
                  onChange={(next) => { setDocumentsList(next); setIsDirty(true); }}
                  emptyText="Upload brochure or legal PDF"
                />
              </div>

              <div className="flex justify-end pt-4">
                <button
                  type="button"
                  onClick={handleSave}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save</span>
                </button>
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 7. NEIGHBORHOOD & CUSTOM POINTS                          */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'neighborhood' && (
            <div className="space-y-6 max-w-4xl">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h2 className="text-base font-bold font-heading text-[#111111]">Surroundings &amp; Custom Points</h2>
                  <p className="text-xs text-[#767676]">
                    Add nearby places or commute destinations (up to 30). Road distance and travel times are computed automatically.
                  </p>
                </div>
                <span className="text-xs font-mono px-2.5 py-1 rounded bg-slate-100 text-slate-700">
                  {neighborhoodPoints.length}/30 points
                </span>
              </div>

              {/* Project map with distance rings & filtered markers */}
              <LocationPicker
                label="Project & Surroundings Map (500m, 1km, 2km rings)"
                value={{
                  latitude: latitude ? parseFloat(latitude) : null,
                  longitude: longitude ? parseFloat(longitude) : null,
                  address: address || [area, city].filter(Boolean).join(', '),
                  city,
                  locality: area,
                }}
                onChange={(loc) => {
                  setLatitude(loc.latitude != null ? String(loc.latitude) : '');
                  setLongitude(loc.longitude != null ? String(loc.longitude) : '');
                  if (loc.address) setAddress(loc.address);
                  setIsDirty(true);
                }}
                showDistanceRings={true}
                extraMarkers={neighborhoodPoints.filter((p) => pointCategoryFilter === 'all' || p.category === pointCategoryFilter)}
              />

              {/* Add a place form */}
              <div className="p-4 rounded-xl border border-[#dedede] bg-white space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h3 className="text-xs font-bold text-[#111]">Add a place</h3>
                  <div className="inline-flex rounded-lg border border-[#ddd] overflow-hidden text-xs">
                    {(['neighbourhood', 'liveability', 'commute'] as const).map((ptType) => (
                      <button
                        key={ptType}
                        type="button"
                        onClick={() => setNewPointType(ptType)}
                        className={`px-3 py-1 font-semibold capitalize cursor-pointer ${newPointType === ptType ? 'bg-[#10261a] text-white' : 'bg-white text-slate-700'}`}
                      >
                        {ptType === 'neighbourhood' ? 'surroundings' : ptType}
                      </button>
                    ))}
                  </div>
                </div>
                <LocationPicker
                  label="Search or click map for this place"
                  height="200px"
                  value={newPointLoc}
                  biasLat={latitude ? parseFloat(latitude) : null}
                  biasLon={longitude ? parseFloat(longitude) : null}
                  onChange={(loc) => {
                    setNewPointLoc(loc);
                    if (!newPointName && loc.address) {
                      setNewPointName(loc.address.split(',')[0].trim());
                    }
                  }}
                />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Place Name *</label>
                    <input
                      type="text"
                      value={newPointName}
                      onChange={(e) => setNewPointName(e.target.value)}
                      placeholder="e.g. Madhurawada Metro"
                      className="w-full p-2 rounded border border-[#ddd]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Category</label>
                    <select
                      value={newPointCategory}
                      onChange={(e) => setNewPointCategory(e.target.value)}
                      className="w-full p-2 rounded border border-[#ddd] bg-white"
                    >
                      {['metro', 'bus', 'school', 'college', 'hospital', 'pharmacy', 'grocery', 'mall', 'park', 'office', 'airport', 'railway', 'restaurant', 'other'].map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Optional Note</label>
                    <input
                      type="text"
                      value={newPointNote}
                      onChange={(e) => setNewPointNote(e.target.value)}
                      placeholder="e.g. Main gate access"
                      className="w-full p-2 rounded border border-[#ddd]"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input type="checkbox" checked={newPointPublic} onChange={(e) => setNewPointPublic(e.target.checked)} />
                    <span>Show on public page</span>
                  </label>
                  <button
                    type="button"
                    disabled={neighborhoodPoints.length >= 30 || !newPointName.trim() || newPointLoc.latitude == null}
                    onClick={async () => {
                      if (newPointLoc.latitude == null || newPointLoc.longitude == null) return;
                      let metrics = { route_unavailable: true, road_distance_km: null as number | null, driving_minutes: null as number | null, walking_minutes: null as number | null };
                      if (latitude && longitude) {
                        try {
                          metrics = await routingApi.pointMetrics({
                            origin_lat: parseFloat(latitude),
                            origin_lon: parseFloat(longitude),
                            dest_lat: newPointLoc.latitude,
                            dest_lon: newPointLoc.longitude,
                            destination_name: newPointName.trim(),
                          });
                        } catch {
                          metrics.route_unavailable = true;
                        }
                      }
                      const nextPoints = [
                        ...neighborhoodPoints,
                        {
                          id: `${Date.now()}`,
                          name: newPointName.trim(),
                          point_type: newPointType,
                          category: newPointCategory,
                          note: newPointNote.trim(),
                          show_on_public_page: newPointPublic,
                          source: 'builder added',
                          latitude: newPointLoc.latitude,
                          longitude: newPointLoc.longitude,
                          address: newPointLoc.address,
                          ...metrics,
                          created_at: new Date().toISOString(),
                        },
                      ];
                      setNeighborhoodPoints(nextPoints);
                      setNewPointName('');
                      setNewPointNote('');
                      setNewPointLoc({ latitude: null, longitude: null, address: '' });
                      setIsDirty(true);
                      if (projectName.trim()) {
                        handleSave(false, true, { neighborhood_points: nextPoints });
                      }
                    }}
                    className="px-4 py-1.5 rounded-lg bg-[#10261a] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    + Add place
                  </button>
                </div>
              </div>

              {/* Suggest nearby places */}
              <div className="p-4 rounded-xl border border-[#dedede] bg-white space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-bold text-[#111]">Suggest nearby places</span>
                  <div className="flex items-center gap-2">
                    <select value={suggestCategory} onChange={(e) => setSuggestCategory(e.target.value)} className="p-1.5 rounded border border-[#ddd] text-xs bg-white">
                      {['metro', 'bus', 'school', 'college', 'hospital', 'pharmacy', 'grocery', 'mall', 'park', 'office', 'airport', 'railway', 'restaurant'].map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!latitude || !longitude || suggestLoading}
                      onClick={async () => {
                        if (!latitude || !longitude) return;
                        setSuggestLoading(true);
                        try {
                          const res = await geocodingApi.nearby(parseFloat(latitude), parseFloat(longitude), suggestCategory, 2000);
                          setSuggestedPlaces(res.results || []);
                          setSuggestSelected({});
                        } catch {
                          setSuggestedPlaces([]);
                        } finally {
                          setSuggestLoading(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg border border-[#10261a] text-[#10261a] text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {suggestLoading ? 'Searching…' : 'Suggest nearby places'}
                    </button>
                  </div>
                </div>

                {suggestedPlaces.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-[#eee]">
                    {suggestedPlaces.map((sp, idx) => (
                      <label key={idx} className="flex items-center justify-between p-2 rounded border border-[#eee] text-xs cursor-pointer">
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={Boolean(suggestSelected[idx])}
                            onChange={(e) => setSuggestSelected((prev) => ({ ...prev, [idx]: e.target.checked }))}
                          />
                          <span className="font-medium">{sp.name}</span>
                          <span className="text-slate-500">({sp.category})</span>
                        </span>
                        <span className="text-slate-600 font-mono">{sp.distance_m} m</span>
                      </label>
                    ))}
                    <button
                      type="button"
                      onClick={async () => {
                        const chosen = suggestedPlaces.filter((_, i) => suggestSelected[i]);
                        const nextItems: any[] = [];
                        for (const sp of chosen) {
                          if (neighborhoodPoints.length + nextItems.length >= 30) break;
                          let metrics = { route_unavailable: true, road_distance_km: null as number | null, driving_minutes: null as number | null, walking_minutes: null as number | null };
                          if (latitude && longitude) {
                            try {
                              metrics = await routingApi.pointMetrics({
                                origin_lat: parseFloat(latitude),
                                origin_lon: parseFloat(longitude),
                                dest_lat: sp.latitude,
                                dest_lon: sp.longitude,
                                destination_name: sp.name,
                              });
                            } catch {
                              metrics.route_unavailable = true;
                            }
                          }
                          nextItems.push({
                            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            name: sp.name,
                            category: sp.category,
                            note: '',
                            show_on_public_page: true,
                            source: 'map suggested',
                            latitude: sp.latitude,
                            longitude: sp.longitude,
                            address: sp.name,
                            ...metrics,
                            created_at: new Date().toISOString(),
                          });
                        }
                        setNeighborhoodPoints((prev) => [...prev, ...nextItems]);
                        setSuggestedPlaces([]);
                        setIsDirty(true);
                      }}
                      className="px-3.5 py-1.5 rounded bg-blue-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      Add selected places
                    </button>
                  </div>
                )}
              </div>

              {/* Saved points list with Neighbourhood/Commute & category filters */}
              <div className="p-4 rounded-xl border border-[#dedede] bg-white space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-bold text-[#111]">Saved Surroundings, Liveability &amp; Commute Points</span>
                  <div className="flex items-center gap-2">
                    <div className="inline-flex rounded-lg border border-[#ddd] overflow-hidden text-[11px]">
                      {(['all', 'neighbourhood', 'liveability', 'commute'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setPointTypeFilter(t)}
                          className={`px-2.5 py-1 font-semibold capitalize cursor-pointer ${pointTypeFilter === t ? 'bg-[#10261a] text-white' : 'bg-white text-slate-700'}`}
                        >
                          {t === 'neighbourhood' ? 'surroundings' : t}
                        </button>
                      ))}
                    </div>
                    <select value={pointCategoryFilter} onChange={(e) => setPointCategoryFilter(e.target.value)} className="p-1.5 rounded border border-[#ddd] text-xs bg-white">
                      <option value="all">All categories</option>
                      {['metro', 'bus', 'school', 'college', 'hospital', 'pharmacy', 'grocery', 'mall', 'park', 'office', 'airport', 'railway', 'restaurant', 'other'].map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                </div>
                {neighborhoodPoints.length === 0 ? (
                  <p className="text-xs text-slate-500">No surroundings or commute points added yet.</p>
                ) : (
                  <div className="space-y-2">
                    {neighborhoodPoints
                      .filter((p) => (pointTypeFilter === 'all' || (p.point_type || 'neighbourhood') === pointTypeFilter) && (pointCategoryFilter === 'all' || p.category === pointCategoryFilter))
                      .map((pt, idx) => (
                        <div key={pt.id || idx} className="p-2.5 rounded-lg border border-[#eee] bg-[#fcfcfc] flex items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-semibold text-slate-900">
                              {pt.name}{' '}
                              <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] capitalize">{!pt.point_type || pt.point_type === 'neighbourhood' ? 'surroundings' : pt.point_type}</span>{' '}
                              <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px]">{pt.category}</span>{' '}
                              <span className="text-[10px] text-slate-500">({pt.source})</span>
                            </div>
                            <div className="text-[11px] text-slate-600">
                              {pt.route_unavailable || pt.road_distance_km == null
                                ? 'Route unavailable'
                                : `${pt.road_distance_km} km road · ${pt.driving_minutes} min drive · ${pt.walking_minutes} min walk`}
                              {pt.note ? ` · ${pt.note}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setNeighborhoodPoints((prev) => prev.filter((_, i) => i !== idx));
                              setIsDirty(true);
                            }}
                            className="text-red-600 hover:text-red-800 cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end pt-4">
                <button
                  type="button"
                  onClick={() => handleSave(false)}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save</span>
                </button>
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 8. OPEN SPACE & LANDSCAPING (Image 11)                   */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'open_space' && (
            <div className="space-y-6 max-w-4xl">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold font-heading text-[#111111]">OPEN SPACE & LANDSCAPING</h2>
                  <p className="text-xs text-[#767676]">7 total landscaping features</p>
                </div>
              </div>

              {/* Landscaped Green Area Card matching Image 11 */}
              <div className="p-5 rounded-xl border-2 border-indigo-200 bg-white space-y-4 shadow-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    {openSpaceImages[0]?.url && (
                      <img src={openSpaceImages[0].thumb_url || openSpaceImages[0].url} alt={openSpaceImages[0].alt || 'Landscaped green area'} className="w-10 h-10 rounded-lg object-cover" />
                    )}
                    <strong className="text-sm text-[#111111]">Landscaped Green Area</strong>
                  </div>
                  <span className="w-6 h-6 rounded-full bg-indigo-600 text-white flex items-center justify-center text-xs">
                    ✓
                  </span>
                </div>

                <MediaUploader
                  label="Open Space & Landscaping Photo"
                  accept="image"
                  multiple={false}
                  items={openSpaceImages}
                  onChange={(next) => { setOpenSpaceImages(next); setIsDirty(true); }}
                  emptyText="Upload a photo of the landscaped green area"
                />

                {/* Tooltip & Info banners matching Image 11 */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
                    <span className="font-bold text-amber-600">?</span>
                    <span>Include tree groves, lawns, gardens</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-center gap-2">
                    <span className="font-bold text-blue-600">ℹ</span>
                    <span>For panoramic views and cross-ventilation corridor</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Area in Square Meters</label>
                    <input
                      type="text"
                      value={landscapedGreenArea}
                      onChange={(e) => setLandscapedGreenArea(e.target.value)}
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">About Landscaped Green Area</label>
                    <input
                      type="text"
                      value={aboutGreenArea}
                      onChange={(e) => setAboutGreenArea(e.target.value)}
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Image Description</label>
                    <input
                      type="text"
                      value={greenAreaImageDesc}
                      onChange={(e) => { setGreenAreaImageDesc(e.target.value); setIsDirty(true); }}
                      placeholder="Describe the landscaped green area image"
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Email Field</label>
                    <input
                      type="email"
                      value={greenAreaEmail}
                      onChange={(e) => { setGreenAreaEmail(e.target.value); setIsDirty(true); }}
                      placeholder="Contact email"
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Select Field</label>
                    <select className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs bg-white">
                      <option>Opt 3 (Premium Landscaping)</option>
                      <option>Opt 2 (Standard)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Date Field</label>
                    <input
                      type="date"
                      defaultValue="2026-07-28"
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Stairs Access</label>
                    <div className="flex gap-4 text-xs">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="stairs"
                          checked={greenAreaStairs === 'yes'}
                          onChange={() => setGreenAreaStairs('yes')}
                        />
                        <span>Yes</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="stairs"
                          checked={greenAreaStairs === 'no'}
                          onChange={() => setGreenAreaStairs('no')}
                        />
                        <span>No</span>
                      </label>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Multi Select Options</label>
                    <div className="flex gap-4 text-xs">
                      <label className="flex items-center gap-1 cursor-pointer">
                        <input type="checkbox" defaultChecked /> <span>Central Park</span>
                      </label>
                      <label className="flex items-center gap-1 cursor-pointer">
                        <input type="checkbox" defaultChecked /> <span>Water Body</span>
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-4">
                <button
                  type="button"
                  onClick={handleSave}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save</span>
                </button>
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 9. INDOOR AMENITIES (Image 12)                           */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'indoor_amenities' && (
            <div className="space-y-6 max-w-4xl">
              <div>
                <h2 className="text-base font-bold font-heading text-[#111111]">INDOOR AMENITIES</h2>
                <p className="text-xs text-[#767676]">12 total amenities</p>
              </div>

              {/* Multipurpose Hall Card matching Image 12 */}
              <div className="p-5 rounded-xl border border-[#dedede] bg-white space-y-4 shadow-2xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <strong className="text-sm text-[#111111]">Multipurpose Hall</strong>
                  </div>
                  <input type="radio" checked readOnly className="w-4 h-4 text-indigo-600" />
                </div>

                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  ? For Parties, Events, etc.
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Is Multipurpose Hall Available?</label>
                    <div className="flex gap-4 text-xs mt-1">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input type="radio" name="mph_avail" defaultChecked /> <span>Yes</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input type="radio" name="mph_avail" /> <span>No</span>
                      </label>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">About Multipurpose Hall</label>
                    <input
                      type="text"
                      defaultValue={indoorAmenities.multipurposeHall.desc}
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Image</label>
                    <button type="button" className="w-full p-3 border border-dashed border-[#ddd] rounded-lg text-xs text-blue-600 hover:bg-slate-50 flex items-center justify-center gap-1.5">
                      <Upload size={14} /> <span>Upload image</span>
                    </button>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Image Description</label>
                    <input
                      type="text"
                      defaultValue="Air-conditioned party hall with banquet seating"
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Indoor Gym Card matching Image 12 */}
              <div className="p-5 rounded-xl border border-[#dedede] bg-white space-y-4 shadow-2xs">
                <div className="flex items-center justify-between">
                  <strong className="text-sm text-[#111111]">Indoor Gym</strong>
                  <input type="radio" checked readOnly className="w-4 h-4 text-indigo-600" />
                </div>

                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  ? Dedicated space for cardio/weights, etc.
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">About Indoor Gym</label>
                    <input
                      type="text"
                      defaultValue={indoorAmenities.indoorGym.desc}
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Image</label>
                    <button type="button" className="w-full p-3 border border-dashed border-[#ddd] rounded-lg text-xs text-blue-600 hover:bg-slate-50 flex items-center justify-center gap-1.5">
                      <Upload size={14} /> <span>Upload image</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-4">
                <button
                  type="button"
                  onClick={handleSave}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save</span>
                </button>
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 10. SUSTAINABILITY & SMART INFRASTRUCTURE (Schema-driven) */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'sustainability' && (() => {
            const susSection = activeSchemaSections.find((s) => s.section_key === 'sustainability');
            const susKeyToStateKey: Record<string, keyof typeof sustainability> = {
              solar_power: 'solarPower',
              rainwater: 'rainwater',
              stp: 'stp',
              ev_charging: 'evCharging',
            };
            const schemaFields = (susSection?.fields || []).filter((f) => f.is_system && f.is_active);
            const fallbackFields = [
              { field_key: 'rainwater', label: 'Rainwater Harvesting', help_text: null },
              { field_key: 'solar_power', label: 'Solar Power Generation', help_text: 'Whether rooftop or solar panels are installed, KW, etc.' },
              { field_key: 'stp', label: 'STP (Sewage Treatment Plant)', help_text: 'Treated water reuse for landscaping, flushing. Capacity, etc.' },
              { field_key: 'ev_charging', label: 'EV Charging Points', help_text: null },
            ];
            const fieldsToRender = schemaFields.length > 0 ? schemaFields : fallbackFields;

            return (
              <div className="space-y-6 max-w-4xl" data-testid="schema-driven-sustainability">
                <div>
                  <h2 className="text-base font-bold font-heading text-[#111111]">
                    {susSection?.title || 'Sustainability & Smart Infrastructure'}
                  </h2>
                </div>

                {fieldsToRender.map((fld: any) => {
                  const stateKey = susKeyToStateKey[fld.field_key];
                  if (!stateKey) return null;
                  return (
                    <div key={fld.field_key} className="p-4 rounded-xl border border-[#dedede] bg-white space-y-2">
                      <strong className="text-xs text-[#111111] block">{fld.label}</strong>
                      {(fld.help_text || fld.tooltip) && (
                        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                          {fld.help_text || fld.tooltip}
                        </div>
                      )}
                      <input
                        type="text"
                        aria-label={fld.label}
                        value={sustainability[stateKey] || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSustainability((prev) => ({ ...prev, [stateKey]: val }));
                          setIsDirty(true);
                        }}
                        className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                      />
                    </div>
                  );
                })}

                <div className="flex justify-end pt-4">
                  <button
                    type="button"
                    onClick={handleSave}
                    className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                  >
                    <Save size={14} />
                    <span>Save</span>
                  </button>
                </div>
              </div>
            );
          })()}

          {/* -------------------------------------------------------- */}
          {/* 11. AREAS FROM MASTER PLAN (Image 14)                    */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'master_plan_areas' && (
            <div className="space-y-6 max-w-4xl">
              <div>
                <h2 className="text-base font-bold font-heading text-[#111111]">Areas from Master Plan</h2>
              </div>

              {/* Total Project Built-Up Area Card matching Image 14 */}
              <div className="p-5 rounded-xl border border-[#dedede] bg-white space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {masterPlanImages[0]?.url && (
                      <img src={masterPlanImages[0].thumb_url || masterPlanImages[0].url} alt={masterPlanImages[0].alt || 'Master plan'} className="w-8 h-8 rounded object-cover" />
                    )}
                    <strong className="text-sm text-[#111111]">Total Project Built-Up Area</strong>
                  </div>
                  <input type="radio" checked readOnly className="w-4 h-4 text-indigo-600" />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                    ? Actual building coverage area only
                  </div>
                  <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 text-xs">
                    ℹ Verified with GHMC master plan submission
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">In Square Meters</label>
                    <input
                      type="text"
                      value={totalBuiltUpArea}
                      onChange={(e) => setTotalBuiltUpArea(e.target.value)}
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Select floating</label>
                    <select className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs bg-white">
                      <option>test22</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-[#333]">Area Field</label>
                    <input
                      type="text"
                      defaultValue="balcony"
                      className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Total Setback Area */}
              <div className="p-5 rounded-xl border border-[#dedede] bg-white space-y-2">
                <strong className="text-sm text-[#111111] block">Total Setback Area (all sides)</strong>
                <input
                  type="text"
                  value={totalSetbackArea}
                  onChange={(e) => setTotalSetbackArea(e.target.value)}
                  placeholder="Enter number..."
                  className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                />
              </div>

              {/* Driveways & Roads */}
              <div className="p-5 rounded-xl border border-[#dedede] bg-white space-y-2">
                <strong className="text-sm text-[#111111] block">Driveways & Roads Area</strong>
                <p className="text-[11px] text-amber-700 bg-amber-50 p-2 rounded">
                  ? Total paved vehicular surface
                </p>
                <input
                  type="text"
                  value={drivewaysArea}
                  onChange={(e) => setDrivewaysArea(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                />
              </div>

              <div className="flex justify-end pt-4">
                <button
                  type="button"
                  onClick={handleSave}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save</span>
                </button>
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 12. UNIT CONFIGURATION (Controlled & Persistent)          */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'unit_configuration' && (
            <div className="space-y-6 max-w-4xl">
              <div className="flex items-center justify-between border-b border-[#eee] pb-4">
                <div>
                  <h2 className="text-base font-bold font-heading text-[#111111]">Unit Configuration</h2>
                  <p className="text-xs text-[#767676]">Add every unit configuration with area, area type, pricing, premiums, and floor plan.</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUnitConfigurations((prev) => [
                      ...prev,
                      {
                        label: `Unit Type ${prev.length + 1}`,
                        bhk: '3 BHK',
                        facing: 'East',
                        area: '',
                        area_type: 'super_built_up',
                        carpet_area: '',
                        balcony_area: '',
                        common_area_share: '',
                        land_share: '',
                        base_rate: baseRate || '',
                        price: '',
                        floor_rise_rate: floorRisePremium || '',
                        floor_rise_start_floor: '',
                        facing_premium: facingPremiumPrice || '',
                        view_premium: viewPremiumPrice || '',
                        parking: carParkingPrice || '',
                        corpus: corpusFundAmount || '',
                        maintenance_deposit: maintenanceDeposit || '',
                        fsi: fsiUsed || '',
                        blocks_available: blocks.map((b) => b.name).join(', '),
                        comments: '',
                        floor_plan_image: '',
                        floor: selectedFloor,
                        archetypes: selectedArchetypes,
                      },
                    ]);
                    setIsDirty(true);
                  }}
                  className="px-3.5 py-2 rounded-lg bg-[#10261a] hover:bg-[#1e6b3a] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Add Unit Configuration</span>
                </button>
              </div>

              {unitConfigurations.length === 0 ? (
                <div className="p-6 rounded-xl border border-dashed border-[#ccc] bg-[#fafafa] text-center space-y-2">
                  <p className="text-xs text-slate-600">No unit configurations added yet.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setUnitConfigurations([
                        {
                          label: '3 BHK Type A',
                          bhk: '3 BHK',
                          facing: 'East',
                          area: '',
                          area_type: 'super_built_up',
                          carpet_area: '',
                          balcony_area: '',
                          common_area_share: '',
                          land_share: '',
                          base_rate: baseRate || '',
                          price: '',
                          floor_rise_rate: '',
                          floor_rise_start_floor: '',
                          facing_premium: '',
                          view_premium: '',
                          parking: '',
                          corpus: '',
                          maintenance_deposit: '',
                          fsi: '',
                          blocks_available: '',
                          comments: '',
                          floor_plan_image: '',
                          floor: selectedFloor,
                          archetypes: selectedArchetypes,
                        },
                      ]);
                      setIsDirty(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    + Add first unit configuration
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {unitConfigurations.map((u, idx) => {
                    const updateUnit = (patch: Record<string, any>) => {
                      setUnitConfigurations((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
                      setIsDirty(true);
                    };
                    return (
                      <div key={idx} className="p-4 rounded-xl border border-[#dedede] bg-white space-y-3">
                        <div className="flex items-center justify-between">
                          <strong className="text-xs text-[#111]">Configuration #{idx + 1}: {u.label || 'Untitled'}</strong>
                          <button
                            type="button"
                            onClick={() => {
                              setUnitConfigurations((prev) => prev.filter((_, i) => i !== idx));
                              setIsDirty(true);
                            }}
                            className="text-xs text-red-600 hover:text-red-800 flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 size={13} /> Delete
                          </button>
                        </div>

                        {unitValidationErrors[idx] && (
                          <div className="p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-800">
                            {unitValidationErrors[idx]}
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Label *</label>
                            <input type="text" value={u.label || ''} onChange={(e) => updateUnit({ label: e.target.value })} placeholder="e.g. 3 BHK East" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">BHK *</label>
                            <input type="text" value={u.bhk || ''} onChange={(e) => updateUnit({ bhk: e.target.value })} placeholder="e.g. 3 BHK" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Facing</label>
                            <input type="text" value={u.facing || ''} onChange={(e) => updateUnit({ facing: e.target.value })} placeholder="e.g. East" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Area Type *</label>
                            <select value={u.area_type || 'super_built_up'} onChange={(e) => updateUnit({ area_type: e.target.value })} className="w-full p-2 rounded border border-[#ddd] bg-white">
                              <option value="super_built_up">Super Built-up</option>
                              <option value="carpet">Carpet</option>
                              <option value="built_up">Built-up</option>
                              <option value="saleable">Saleable</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Area (sq ft) *</label>
                            <input type="number" value={u.area ?? ''} onChange={(e) => updateUnit({ area: e.target.value })} placeholder="e.g. 1650" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Carpet Area (sq ft)</label>
                            <input type="number" value={u.carpet_area ?? ''} onChange={(e) => updateUnit({ carpet_area: e.target.value })} placeholder="e.g. 1180" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Balcony Area (sq ft)</label>
                            <input type="number" value={u.balcony_area ?? ''} onChange={(e) => updateUnit({ balcony_area: e.target.value })} placeholder="e.g. 120" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Total Price (₹) *</label>
                            <input type="number" value={u.price ?? ''} onChange={(e) => updateUnit({ price: e.target.value })} placeholder="e.g. 10500000" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Base Rate (₹/sq ft)</label>
                            <input type="number" value={u.base_rate ?? ''} onChange={(e) => updateUnit({ base_rate: e.target.value })} placeholder="e.g. 6500" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Common Area Share</label>
                            <input type="text" value={u.common_area_share ?? ''} onChange={(e) => updateUnit({ common_area_share: e.target.value })} placeholder="e.g. 22%" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Land Share (UDS)</label>
                            <input type="text" value={u.land_share ?? ''} onChange={(e) => updateUnit({ land_share: e.target.value })} placeholder="e.g. 52 sq yds" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Floor Rise Rate</label>
                            <input type="text" value={u.floor_rise_rate ?? ''} onChange={(e) => updateUnit({ floor_rise_rate: e.target.value })} placeholder="e.g. 25" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Floor Rise Start Floor</label>
                            <input type="number" value={u.floor_rise_start_floor ?? ''} onChange={(e) => updateUnit({ floor_rise_start_floor: e.target.value })} placeholder="e.g. 5" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Facing Premium</label>
                            <input type="text" value={u.facing_premium ?? ''} onChange={(e) => updateUnit({ facing_premium: e.target.value })} placeholder="e.g. 150" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">View Premium</label>
                            <input type="text" value={u.view_premium ?? ''} onChange={(e) => updateUnit({ view_premium: e.target.value })} placeholder="e.g. 200" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Parking</label>
                            <input type="text" value={u.parking ?? ''} onChange={(e) => updateUnit({ parking: e.target.value })} placeholder="e.g. 2 Covered" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Corpus Fund</label>
                            <input type="text" value={u.corpus ?? ''} onChange={(e) => updateUnit({ corpus: e.target.value })} placeholder="e.g. 75000" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Maintenance Deposit</label>
                            <input type="text" value={u.maintenance_deposit ?? ''} onChange={(e) => updateUnit({ maintenance_deposit: e.target.value })} placeholder="e.g. 60000" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">FSI</label>
                            <input type="text" value={u.fsi ?? ''} onChange={(e) => updateUnit({ fsi: e.target.value })} placeholder="e.g. 2.5" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Blocks Available</label>
                            <input type="text" value={u.blocks_available ?? ''} onChange={(e) => updateUnit({ blocks_available: e.target.value })} placeholder="e.g. Tower A, Tower B" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                          <div>
                            <label className="block text-[11px] font-semibold mb-1">Comments</label>
                            <input type="text" value={u.comments ?? ''} onChange={(e) => updateUnit({ comments: e.target.value })} placeholder="Unit configuration notes" className="w-full p-2 rounded border border-[#ddd]" />
                          </div>
                          <div>
                            <MediaUploader
                              label="Floor Plan Image"
                              accept="image"
                              multiple={false}
                              items={u.floor_plan_image ? [{ url: u.floor_plan_image, filename: 'Floor Plan' }] : []}
                              onChange={(next) => updateUnit({ floor_plan_image: next[0]?.url || '' })}
                              emptyText="Upload floor plan image"
                            />
                          </div>
                        </div>
                        {(() => {
                          const unitSec = activeSchemaSections.find((s) => s.section_key === 'unit_configuration');
                          const unitCustomFields = (unitSec?.fields || []).filter((f) => !f.is_system && f.is_active !== false);
                          if (unitCustomFields.length === 0) return null;
                          return (
                            <div className="pt-2 border-t border-[#eee]" data-testid="unit-config-custom-fields">
                              <DynamicFields
                                fields={unitCustomFields}
                                values={u.custom_fields || {}}
                                onChange={(k, v) =>
                                  updateUnit({
                                    custom_fields: { ...(u.custom_fields || {}), [k]: v },
                                  })
                                }
                                bare
                                dataTestId={`unit-custom-fields-${idx}`}
                              />
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex justify-end pt-4">
                <button
                  type="button"
                  onClick={() => {
                    let nextUnits = unitConfigurations;
                    if (nextUnits.length === 0) {
                      nextUnits = [
                        {
                          label: 'Default Floor Config',
                          bhk: '3 BHK',
                          facing: 'East',
                          area: 1500,
                          area_type: 'super_built_up',
                          price: 9000000,
                          floor: selectedFloor,
                          archetypes: selectedArchetypes,
                        },
                      ];
                      setUnitConfigurations(nextUnits);
                    }
                    handleSave(false, false, { unit_configurations: nextUnits });
                  }}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save Unit Configuration</span>
                </button>
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 12B. OUTDOOR AMENITIES                                   */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'outdoor_amenities' && (
            <div className="space-y-6 max-w-4xl">
              <div className="flex items-center justify-between border-b border-[#eee] pb-4">
                <div>
                  <h2 className="text-base font-bold font-heading text-[#111111]">Outdoor Amenities</h2>
                  <p className="text-xs text-[#767676]">Enter the outdoor, landscape, and recreational facilities provided in this project.</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleSave(false)}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save Outdoor Amenities</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">Central Green / Park Area</label>
                  <input
                    type="text"
                    value={outdoorAmenities.centralGreenArea}
                    onChange={(e) => setOutdoorAmenities({ ...outdoorAmenities, centralGreenArea: e.target.value })}
                    placeholder="e.g. 4.5 acres / 68% open space"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">Jogging / Walking Track Length (m)</label>
                  <input
                    type="text"
                    value={outdoorAmenities.joggingTrackMeters}
                    onChange={(e) => setOutdoorAmenities({ ...outdoorAmenities, joggingTrackMeters: e.target.value })}
                    placeholder="e.g. 1200 m"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">Clubhouse Area (sq ft)</label>
                  <input
                    type="text"
                    value={outdoorAmenities.clubhouseSqFt}
                    onChange={(e) => setOutdoorAmenities({ ...outdoorAmenities, clubhouseSqFt: e.target.value })}
                    placeholder="e.g. 35,000 sq ft"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">Outdoor Sports Courts</label>
                  <input
                    type="text"
                    value={outdoorAmenities.sportsCourts}
                    onChange={(e) => setOutdoorAmenities({ ...outdoorAmenities, sportsCourts: e.target.value })}
                    placeholder="e.g. Tennis, Half-Basketball, Cricket Net"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                {[
                  ['swimmingPool', 'Swimming Pool'],
                  ['childrensPlayArea', "Children's Play Area"],
                  ['amphitheatre', 'Amphitheatre'],
                  ['seniorCitizenZone', 'Senior Citizen Sit-out'],
                  ['petPark', 'Pet Park'],
                ].map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 p-2.5 rounded-lg border border-[#ddd] bg-[#fcfcfc] text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean((outdoorAmenities as any)[key])}
                      onChange={(e) => setOutdoorAmenities({ ...outdoorAmenities, [key]: e.target.checked })}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1 text-[#333]">Additional Outdoor Notes</label>
                <textarea
                  rows={3}
                  value={outdoorAmenities.notes}
                  onChange={(e) => setOutdoorAmenities({ ...outdoorAmenities, notes: e.target.value })}
                  placeholder="Describe any other outdoor facilities, podium gardens, or Phase-wise delivery notes..."
                  className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                />
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 12C. CYCLING INFRASTRUCTURE                              */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'cycling' && (
            <div className="space-y-6 max-w-4xl">
              <div className="flex items-center justify-between border-b border-[#eee] pb-4">
                <div>
                  <h2 className="text-base font-bold font-heading text-[#111111]">Cycling Infrastructure</h2>
                  <p className="text-xs text-[#767676]">Enter dedicated cycle tracks, bicycle parking, and external cycling connectivity.</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleSave(false)}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save Cycling Details</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">Cycle Track Length (m / km)</label>
                  <input
                    type="text"
                    value={cyclingInfra.trackLengthMeters}
                    onChange={(e) => setCyclingInfra({ ...cyclingInfra, trackLengthMeters: e.target.value })}
                    placeholder="e.g. 1.5 km perimeter loop"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">Track Width (m)</label>
                  <input
                    type="text"
                    value={cyclingInfra.trackWidthMeters}
                    onChange={(e) => setCyclingInfra({ ...cyclingInfra, trackWidthMeters: e.target.value })}
                    placeholder="e.g. 2.2 m"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">Surface Type</label>
                  <input
                    type="text"
                    value={cyclingInfra.surfaceType}
                    onChange={(e) => setCyclingInfra({ ...cyclingInfra, surfaceType: e.target.value })}
                    placeholder="e.g. Synthetic EPDM / Asphalt"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">Covered Bicycle Parking Bays</label>
                  <input
                    type="text"
                    value={cyclingInfra.bicycleParkingBays}
                    onChange={(e) => setCyclingInfra({ ...cyclingInfra, bicycleParkingBays: e.target.value })}
                    placeholder="e.g. 120 bays across towers"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">E-Bike Charging Points</label>
                  <input
                    type="text"
                    value={cyclingInfra.ebikeChargingPoints}
                    onChange={(e) => setCyclingInfra({ ...cyclingInfra, ebikeChargingPoints: e.target.value })}
                    placeholder="e.g. 12 points"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">External / Public Cycle Track Link</label>
                  <input
                    type="text"
                    value={cyclingInfra.externalTrackLink}
                    onChange={(e) => setCyclingInfra({ ...cyclingInfra, externalTrackLink: e.target.value })}
                    placeholder="e.g. Direct gate access to ORR Solar Cycling Track"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 p-2.5 rounded-lg border border-[#ddd] bg-[#fcfcfc] text-xs cursor-pointer max-w-sm">
                <input
                  type="checkbox"
                  checked={cyclingInfra.dedicatedSeparatedTrack}
                  onChange={(e) => setCyclingInfra({ ...cyclingInfra, dedicatedSeparatedTrack: e.target.checked })}
                />
                <span>Physically separated from vehicular driveway</span>
              </label>

              <div>
                <label className="block text-xs font-semibold mb-1 text-[#333]">Cycling Infrastructure Notes</label>
                <textarea
                  rows={3}
                  value={cyclingInfra.notes}
                  onChange={(e) => setCyclingInfra({ ...cyclingInfra, notes: e.target.value })}
                  placeholder="Any additional details on bicycle sharing, ramps, or repair stations..."
                  className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                />
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* 12D. SAFETY & SECURITY FEATURES                          */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'safety_security' && (
            <div className="space-y-6 max-w-4xl">
              <div className="flex items-center justify-between border-b border-[#eee] pb-4">
                <div>
                  <h2 className="text-base font-bold font-heading text-[#111111]">Safety &amp; Security Features</h2>
                  <p className="text-xs text-[#767676]">Enter physical security, fire safety, structural compliance, and child-safety details.</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleSave(false)}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save Safety Details</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">CCTV Coverage</label>
                  <input
                    type="text"
                    value={safetySecurity.cctvCoverage}
                    onChange={(e) => setSafetySecurity({ ...safetySecurity, cctvCoverage: e.target.value })}
                    placeholder="e.g. Entry/Exit gates, perimeter, basements & all lifts"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">Access Control System</label>
                  <input
                    type="text"
                    value={safetySecurity.accessControl}
                    onChange={(e) => setSafetySecurity({ ...safetySecurity, accessControl: e.target.value })}
                    placeholder="e.g. Boom barriers, MyGate, Video Door Phone & Biometric lobby"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">Fire Safety &amp; NOC Status</label>
                  <input
                    type="text"
                    value={safetySecurity.fireNocStatus}
                    onChange={(e) => setSafetySecurity({ ...safetySecurity, fireNocStatus: e.target.value })}
                    placeholder="e.g. Provisional Fire NOC obtained; sprinklers & smoke detectors"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">Seismic Zone Compliance</label>
                  <input
                    type="text"
                    value={safetySecurity.seismicZone}
                    onChange={(e) => setSafetySecurity({ ...safetySecurity, seismicZone: e.target.value })}
                    placeholder="e.g. Zone II / Zone III RCC shear wall design"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">Emergency Power Backup</label>
                  <input
                    type="text"
                    value={safetySecurity.powerBackup}
                    onChange={(e) => setSafetySecurity({ ...safetySecurity, powerBackup: e.target.value })}
                    placeholder="e.g. 100% DG backup for lifts, water pumps & common lighting"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#333]">Balcony Railing Height (m)</label>
                  <input
                    type="text"
                    value={safetySecurity.balconyRailingHeightM}
                    onChange={(e) => setSafetySecurity({ ...safetySecurity, balconyRailingHeightM: e.target.value })}
                    placeholder="e.g. 1.2 m toughened glass / MS railing"
                    className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 p-2.5 rounded-lg border border-[#ddd] bg-[#fcfcfc] text-xs cursor-pointer max-w-sm">
                <input
                  type="checkbox"
                  checked={safetySecurity.mannedSecurity24x7}
                  onChange={(e) => setSafetySecurity({ ...safetySecurity, mannedSecurity24x7: e.target.checked })}
                />
                <span>24/7 Manned Security Cabin &amp; Visitor Log</span>
              </label>

              <div>
                <label className="block text-xs font-semibold mb-1 text-[#333]">Additional Safety Notes</label>
                <textarea
                  rows={3}
                  value={safetySecurity.notes}
                  onChange={(e) => setSafetySecurity({ ...safetySecurity, notes: e.target.value })}
                  placeholder="Describe refuge floors, anti-skid tiles, gas leak detectors, etc..."
                  className="w-full p-2.5 rounded-lg border border-[#ddd] text-xs"
                />
              </div>
            </div>
          )}

          {/* Contact & Documents Dedicated Sections (BUG-040, BUG-041) */}
          {activeSubItem === 'contact' && (
            <div className="space-y-6 max-w-4xl" data-testid="builder-contact-section">
              <div>
                <h2 className="text-base font-bold font-heading text-[#111111]">Contact Details</h2>
                <p className="text-xs text-[#767676]">Primary sales contact shown to customers and used on enquiry replies.</p>
              </div>
              {renderSchemaSystemFields(
                'contact',
                [
                  { field_key: 'contact_name', label: 'Contact Name', field_type: 'text', is_required: true, placeholder: 'e.g., Sales Desk' },
                  { field_key: 'contact_channel', label: 'Contact Phone or Email', field_type: 'text', is_required: true, placeholder: 'e.g., +91 9876543210 or sales@builder.com' },
                ],
                {
                  contact_name: contactName,
                  contact_channel: contactPhone || contactEmail,
                },
                (key, val) => {
                  setIsDirty(true);
                  const s = String(val);
                  if (key === 'contact_name') setContactName(s);
                  else if (key === 'contact_channel') {
                    if (s.includes('@')) {
                      setContactEmail(s);
                    } else {
                      setContactPhone(s);
                    }
                  }
                },
                'schema-driven-contact'
              )}
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => handleSave(false)}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Save size={14} />
                  <span>Save Contact</span>
                </button>
              </div>
            </div>
          )}

          {activeSubItem === 'documents' && (
            <div className="space-y-6 max-w-4xl" data-testid="builder-documents-section">
              <div>
                <h2 className="text-base font-bold font-heading text-[#111111]">Project Documents</h2>
                <p className="text-xs text-[#767676]">RERA certificates, brochures, and sanctioned plans attached to this project.</p>
              </div>
              {documentsList.length > 0 ? (
                <ul className="space-y-2">
                  {documentsList.map((doc: any, idx: number) => (
                    <li key={`${doc.url || doc.name}-${idx}`} className="flex items-center justify-between p-3 rounded-lg bg-white border border-[#dedede] text-xs">
                      <span className="font-semibold text-[#111]">{doc.title || doc.name || doc.filename || `Document ${idx + 1}`}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setDocumentsList(documentsList.filter((_, i) => i !== idx));
                          setIsDirty(true);
                        }}
                        className="text-rose-600 hover:text-rose-800 p-1 cursor-pointer"
                        title="Remove document"
                      >
                        <Trash2 size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#767676]">No project documents attached yet. Upload files under Project Status &amp; Ownership.</p>
              )}
            </div>
          )}

          {/* Admin-added fields for active section (Additional details) */}
          {(() => {
            const inlineMigrated = new Set([
              'project',
              'scale_density',
              'status_ownership',
              'pricing',
              'unit_configuration',
              'contact',
            ]);
            const subToSchemaKeys = (sub: string): string[] => {
              if (sub === 'project') return ['project_location'];
              if (sub === 'pricing') return ['offers'];
              if (sub === 'outdoor_amenities') return ['outdoor_amenities', 'amenities'];
              if (sub === 'indoor_amenities') return ['indoor_amenities', 'amenities'];
              if (sub === 'open_space') return ['open_space', 'master_plan_areas'];
              if (sub === 'master_plan_areas') return ['master_plan_areas'];
              if (sub === 'cycling') return ['cycling'];
              if (sub === 'blocks') return ['blocks'];
              if (inlineMigrated.has(sub)) return [];
              return [sub];
            };
            const schemaKeys = subToSchemaKeys(activeSubItem);
            const matchedSecs = activeSchemaSections.filter(
              (s) => schemaKeys.includes(s.section_key) && s.is_active
            );
            if (matchedSecs.length === 0) return null;
            const customSec = matchedSecs.find((s) => !s.is_system);
            if (customSec) {
              return (
                <div className="bg-white rounded-2xl border border-[#e5e5e5] p-6 space-y-4">
                  <div>
                    <h2 className="text-xl font-bold text-[#111111]">{customSec.title}</h2>
                    {customSec.description && (
                      <p className="text-xs text-[#5c5c5c] mt-1">{customSec.description}</p>
                    )}
                  </div>
                  <DynamicFields
                    fields={customSec.fields}
                    values={dynamicFields}
                    onChange={handleDynamicFieldChange}
                    title={customSec.title}
                  />
                </div>
              );
            }
            const combinedFields = matchedSecs.flatMap((s) => s.fields || []);
            return (
              <DynamicFields
                fields={combinedFields}
                values={dynamicFields}
                onChange={handleDynamicFieldChange}
              />
            );
          })()}

          {/* -------------------------------------------------------- */}
          {/* 13. VIEW SUMMARY TAB (Registry-driven)                   */}
          {/* -------------------------------------------------------- */}
          {activeSubItem === 'summary' && (
            <BuilderSummaryView
              propertyData={buildSummaryPropertyData()}
              completeness={completeness}
              onEditSection={(secId) => navigateToSection(secId)}
              onPublish={handlePublishChangesNow}
              isPublishing={isSaving}
            />
          )}

        </main>
      </div>
    </div>
  );
};
