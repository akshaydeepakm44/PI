import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import L from 'leaflet';
import {
  ArrowLeft,
  MapPin,
  Heart,
  Share2,
  MessageSquare,
  Building2,
  Calendar,
  Maximize2,
  Layers,
  Home,
  ShieldCheck,
  CheckCircle2,
  FileText,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  X,
  Send,
  AlertTriangle,
  AlertCircle,
  Sparkles,
  Trees,
  Dumbbell,
  Shield,
  Bike,
  Check,
} from 'lucide-react';
import { propertyApi, wishlistApi, enquiryApi } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Badge } from '../../components/common/Badge';
import { ReportMapConcernModal } from '../../components/common/ReportMapConcernModal';
import { CustomerPropertyCard } from '../../components/customer/CustomerPropertyCard';

export const CustomerPropertyDetailPage: React.FC = () => {
  const { propertyId, id } = useParams<{ propertyId?: string; id?: string }>();
  const resolvedId = parseInt(propertyId || id || '0', 10);
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [mapConcernOpen, setMapConcernOpen] = useState(false);

  // Enquiry form state
  const [buyerName, setBuyerName] = useState(user?.full_name || '');
  const [buyerEmail, setBuyerEmail] = useState(user?.email || '');
  const [buyerPhone, setBuyerPhone] = useState(user?.phone || '');
  const [enquiryMsg, setEnquiryMsg] = useState('');
  const [enquirySuccess, setEnquirySuccess] = useState<string | null>(null);
  const [enquiryError, setEnquiryError] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const enquirySectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (user) {
      setBuyerName((prev) => prev || user.full_name || '');
      setBuyerEmail((prev) => prev || user.email || '');
      setBuyerPhone((prev) => prev || user.phone || '');
    }
  }, [user]);

  const {
    data: property,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['customer-property-detail', resolvedId],
    queryFn: () => propertyApi.getProperty(resolvedId),
    enabled: resolvedId > 0,
  });

  const { data: allProperties = [] } = useQuery({
    queryKey: ['customer-explore-properties'],
    queryFn: () => propertyApi.getProperties(),
  });

  const { data: wishlist = [] } = useQuery({
    queryKey: ['user-wishlist'],
    queryFn: () => wishlistApi.getWishlist(),
  });

  // Record recently viewed property ID
  useEffect(() => {
    if (!property?.id) return;
    try {
      const key = `hiin_recently_viewed_${user?.id || 'anon'}`;
      const raw = localStorage.getItem(key);
      const prev: number[] = raw ? JSON.parse(raw) : [];
      const next = [property.id, ...(Array.isArray(prev) ? prev.filter((x) => x !== property.id) : [])].slice(0, 6);
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* ignore storage errors */
    }
  }, [property?.id, user?.id]);

  // Reset gallery index when switching properties
  useEffect(() => {
    setActivePhotoIdx(0);
    setLightboxOpen(false);
    setEnquirySuccess(null);
    setEnquiryError(null);
  }, [resolvedId]);

  const savedIdSet = useMemo(() => {
    const ids = new Set<number>();
    wishlist.forEach((w: any) => {
      const pid = w.property?.id || w.property_id;
      if (pid) ids.add(pid);
    });
    return ids;
  }, [wishlist]);

  const isSaved = property ? savedIdSet.has(property.id) : false;

  const toggleSaveMutation = useMutation({
    mutationFn: async (targetId: number) => {
      if (savedIdSet.has(targetId)) {
        await wishlistApi.removeFromWishlist(targetId);
      } else {
        await wishlistApi.addToWishlist(targetId);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['user-wishlist'] });
    },
  });

  const enquiryMutation = useMutation({
    mutationFn: () =>
      enquiryApi.submitEnquiry({
        property_id: resolvedId,
        buyer_name: buyerName.trim(),
        buyer_email: buyerEmail.trim(),
        buyer_phone: buyerPhone.trim() || undefined,
        message: enquiryMsg.trim(),
      }),
    onSuccess: () => {
      setEnquirySuccess('Your enquiry has been sent to the builder. You can track replies in My Enquiries.');
      setEnquiryError(null);
      setEnquiryMsg('');
      queryClient.invalidateQueries({ queryKey: ['buyer-enquiries'] });
    },
    onError: (err: any) => {
      setEnquiryError(err?.response?.data?.detail || 'Could not submit enquiry. Please try again.');
    },
  });

  const galleryImages = useMemo(() => {
    if (!property) return [];
    const list: Array<{ url: string; caption?: string }> = [];
    if (Array.isArray(property.photos)) {
      property.photos.forEach((ph: any) => {
        const url = typeof ph === 'string' ? ph : ph?.url;
        if (url) list.push({ url, caption: typeof ph === 'object' ? ph?.caption : undefined });
      });
    }
    if (property.site_plan_url) {
      list.push({ url: property.site_plan_url, caption: 'Site / Master Plan' });
    }
    return list;
  }, [property]);

  const hasValidCoords = Boolean(
    property &&
      typeof property.latitude === 'number' &&
      typeof property.longitude === 'number' &&
      !isNaN(property.latitude) &&
      !isNaN(property.longitude) &&
      !(property.latitude === 0 && property.longitude === 0)
  );

  useEffect(() => {
    if (!hasValidCoords || !property || !mapContainerRef.current) return;
    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
    }

    const map = L.map(mapContainerRef.current, {
      center: [property.latitude, property.longitude],
      zoom: 14,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const icon = L.divIcon({
      className: 'customer-detail-pin',
      html: `<div style="background:#111111;color:#fff;padding:4px 10px;border-radius:14px;font-size:11px;font-weight:600;border:2px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.3);white-space:nowrap">${property.name}</div>`,
      iconSize: [140, 26],
      iconAnchor: [70, 13],
    });
    L.marker([property.latitude, property.longitude], { icon }).addTo(map);

    mapInstanceRef.current = map;
    setTimeout(() => map.invalidateSize(), 200);

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [hasValidCoords, property]);

  const relatedProperties = useMemo(() => {
    if (!property) return [];
    return allProperties
      .filter((p) => p.id !== property.id)
      .sort((a, b) => {
        const aSameCity = a.city?.toLowerCase() === property.city?.toLowerCase() ? 1 : 0;
        const bSameCity = b.city?.toLowerCase() === property.city?.toLowerCase() ? 1 : 0;
        return bSameCity - aSameCity;
      })
      .slice(0, 3);
  }, [allProperties, property]);

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2500);
    } catch {
      /* clipboard unavailable */
    }
  };

  if (isLoading) {
    return <LoadingSpinner message="Loading property profile..." />;
  }

  if (isError || !property) {
    return (
      <div className="bg-white rounded-2xl border border-[#e6e6e6] p-10 text-center space-y-3">
        <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
        <h1 className="text-xl font-heading text-[#111111]">Property not found</h1>
        <p className="text-xs text-[#666666]">This listing may have been removed or is not yet published.</p>
        <Link
          to="/customer/properties"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#111111] text-white text-xs font-semibold"
        >
          <ArrowLeft size={14} /> Back to Explore Properties
        </Link>
      </div>
    );
  }

  const md = property.modules_data || {};
  const unitConfigs: any[] = Array.isArray(md.unit_configurations) ? md.unit_configurations : [];
  const neighborhoodPoints: any[] = Array.isArray(md.neighborhood_points) ? md.neighborhood_points : [];
  const outdoorAmenities = md.outdoor_amenities || null;
  const indoorAmenities = md.indoor_amenities || null;
  const sustainability = md.sustainability || null;
  const safety = md.safety || null;
  const cycling = md.cycling_infrastructure || null;

  const overviewCards = [
    property.area
      ? {
          label: 'Project Area',
          value: `${property.area.toLocaleString('en-IN')} ${property.area_unit || 'sq ft'}`,
          icon: Maximize2,
        }
      : null,
    property.unit_count
      ? { label: 'Total Units', value: property.unit_count.toLocaleString('en-IN'), icon: Home }
      : null,
    property.towers ? { label: 'Towers / Blocks', value: String(property.towers), icon: Building2 } : null,
    property.floors ? { label: 'Floors', value: String(property.floors), icon: Layers } : null,
    unitConfigs.length > 0
      ? {
          label: 'Configurations',
          value: Array.from(new Set(unitConfigs.map((u) => u?.bhk).filter(Boolean))).join(', ') || `${unitConfigs.length} options`,
          icon: Home,
        }
      : null,
    property.asking_price ? { label: 'Price Range', value: property.asking_price, icon: Sparkles } : null,
    property.possession_date ? { label: 'Possession', value: property.possession_date, icon: Calendar } : null,
    property.construction_status
      ? { label: 'Project Status', value: property.construction_status, icon: ShieldCheck }
      : null,
    property.rera_number ? { label: 'RERA ID', value: property.rera_number, icon: ShieldCheck } : null,
  ].filter((item): item is { label: string; value: string; icon: any } => item !== null);

  const documentItems: Array<{ name: string; url: string; kind: string }> = [];
  if (property.brochure_url) documentItems.push({ name: 'Project Brochure', url: property.brochure_url, kind: 'Brochure' });
  if (property.site_plan_url) documentItems.push({ name: 'Site / Master Plan', url: property.site_plan_url, kind: 'Plan' });
  if (property.survey_sketch_url) documentItems.push({ name: 'Survey Sketch', url: property.survey_sketch_url, kind: 'Survey' });
  if (Array.isArray(property.documents)) {
    property.documents.forEach((doc: any) => {
      if (doc?.url) documentItems.push({ name: doc.name || 'Project Document', url: doc.url, kind: 'Document' });
    });
  }

  const amenityTags: string[] = Array.isArray(property.amenities) ? property.amenities.filter(Boolean) : [];
  const indoorList = indoorAmenities
    ? Object.entries(indoorAmenities)
        .filter(([, val]: [string, any]) => val && val.available)
        .map(([k, val]: [string, any]) => ({
          name: k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()),
          detail: [val.desc, val.floor ? `Floor: ${val.floor}` : ''].filter(Boolean).join(' · '),
        }))
    : [];

  const outdoorList: Array<{ name: string; detail?: string }> = [];
  if (outdoorAmenities) {
    if (outdoorAmenities.swimmingPool) outdoorList.push({ name: 'Swimming Pool' });
    if (outdoorAmenities.childrensPlayArea) outdoorList.push({ name: "Children's Play Area" });
    if (outdoorAmenities.amphitheatre) outdoorList.push({ name: 'Amphitheatre' });
    if (outdoorAmenities.seniorCitizenZone) outdoorList.push({ name: 'Senior Citizen Zone' });
    if (outdoorAmenities.petPark) outdoorList.push({ name: 'Pet Park' });
    if (outdoorAmenities.clubhouseSqFt)
      outdoorList.push({ name: 'Clubhouse', detail: `${outdoorAmenities.clubhouseSqFt} sq ft` });
    if (outdoorAmenities.joggingTrackMeters)
      outdoorList.push({ name: 'Jogging Track', detail: `${outdoorAmenities.joggingTrackMeters} m` });
    if (outdoorAmenities.centralGreenArea)
      outdoorList.push({ name: 'Landscaped Gardens', detail: String(outdoorAmenities.centralGreenArea) });
    if (outdoorAmenities.sportsCourts)
      outdoorList.push({ name: 'Sports Courts', detail: String(outdoorAmenities.sportsCourts) });
  }

  const safetyList: Array<{ name: string; detail?: string }> = [];
  if (safety) {
    if (safety.mannedSecurity24x7) safetyList.push({ name: '24×7 Manned Security' });
    if (safety.cctvCoverage) safetyList.push({ name: 'CCTV Coverage', detail: String(safety.cctvCoverage) });
    if (safety.accessControl) safetyList.push({ name: 'Access Control', detail: String(safety.accessControl) });
    if (safety.fireNocStatus) safetyList.push({ name: 'Fire NOC', detail: String(safety.fireNocStatus) });
    if (safety.powerBackup) safetyList.push({ name: 'Power Backup', detail: String(safety.powerBackup) });
  }

  const sustList: Array<{ name: string; detail?: string }> = [];
  if (sustainability) {
    if (sustainability.solarPower) sustList.push({ name: 'Solar Power', detail: String(sustainability.solarPower) });
    if (sustainability.rainwater) sustList.push({ name: 'Rainwater Harvesting', detail: String(sustainability.rainwater) });
    if (sustainability.stp) sustList.push({ name: 'STP / Water Recycling', detail: String(sustainability.stp) });
    if (sustainability.evCharging) sustList.push({ name: 'EV Charging', detail: String(sustainability.evCharging) });
  }

  const hasAnyAmenities =
    amenityTags.length > 0 || indoorList.length > 0 || outdoorList.length > 0 || safetyList.length > 0 || sustList.length > 0 || Boolean(cycling?.trackLengthMeters || cycling?.bicycleParkingBays);

  return (
    <div className="space-y-8 pb-12">
      {/* Breadcrumb */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <Link
          to="/customer/properties"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#666666] hover:text-[#111111]"
        >
          <ArrowLeft size={14} />
          <span>Back to Explore Properties</span>
        </Link>
        <span className="text-[11px] font-mono text-[#767676]">Listing ID #{property.id}</span>
      </div>

      {/* A. PROPERTY HEADER */}
      <section className="bg-white rounded-2xl border border-[#e6e6e6] p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
        <div className="space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            {property.construction_status && <Badge variant="verified">{property.construction_status}</Badge>}
            <span className="text-[11px] font-medium uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#f2f2f2] text-[#333333]">
              {property.property_type?.replace('_', ' ')}
            </span>
            {property.verification_status && (
              <span className="text-[11px] text-[#666666]">{property.verification_status}</span>
            )}
          </div>
          <h1 className="text-3xl sm:text-4xl font-heading font-normal text-[#111111]">{property.name}</h1>
          <div className="flex items-center gap-4 flex-wrap text-xs text-[#666666]">
            <span className="inline-flex items-center gap-1">
              <MapPin size={14} className="text-[#1e6b3a]" />
              {property.locality}, {property.city}
              {property.state ? `, ${property.state}` : ''}
            </span>
            {property.seller_name && (
              <span className="inline-flex items-center gap-1">
                <Building2 size={14} className="text-[#767676]" />
                Developed by <strong className="text-[#111111] font-semibold">{property.seller_name}</strong>
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-3 shrink-0">
          <div className="lg:text-right">
            <span className="text-[11px] uppercase tracking-wider text-[#767676] block">Price Range</span>
            <p className="text-2xl font-heading font-normal text-[#111111]">
              {property.asking_price || 'Price on request'}
            </p>
            {property.rate_per_sqft && (
              <span className="text-xs text-[#666666]">
                ₹{property.rate_per_sqft.toLocaleString('en-IN')} / sq ft
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => toggleSaveMutation.mutate(property.id)}
              disabled={toggleSaveMutation.isPending}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                isSaved
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : 'bg-white border-[#e6e6e6] text-[#111111] hover:bg-[#f7f7f7]'
              }`}
            >
              <Heart size={14} fill={isSaved ? 'currentColor' : 'none'} />
              <span>{isSaved ? 'Saved' : 'Save'}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#e6e6e6] bg-white hover:bg-[#f7f7f7] text-[#111111] text-xs font-semibold transition-colors cursor-pointer"
            >
              {shareCopied ? <Check size={14} className="text-[#1e6b3a]" /> : <Share2 size={14} />}
              <span>{shareCopied ? 'Link Copied' : 'Share'}</span>
            </button>

            <button
              type="button"
              onClick={() => enquirySectionRef.current?.scrollIntoView({ behavior: 'smooth' })}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#111111] hover:bg-[#2a2a2a] text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <MessageSquare size={14} />
              <span>Enquire Now</span>
            </button>
          </div>
        </div>
      </section>

      {/* B. PROPERTY IMAGE GALLERY */}
      <section className="bg-white rounded-2xl border border-[#e6e6e6] p-4 sm:p-5 space-y-3">
        {galleryImages.length === 0 ? (
          <div className="h-64 rounded-xl bg-[#f6f7f9] border border-dashed border-[#e6e6e6] flex flex-col items-center justify-center text-[#767676] gap-2">
            <Building2 size={28} className="text-[#949494]" />
            <p className="text-xs">No property photos uploaded by the builder yet.</p>
          </div>
        ) : (
          <>
            <div className="relative h-72 sm:h-[420px] rounded-xl overflow-hidden bg-[#f2f2f2] group">
              <img
                src={galleryImages[activePhotoIdx]?.url}
                alt={galleryImages[activePhotoIdx]?.caption || property.name}
                onClick={() => setLightboxOpen(true)}
                className="w-full h-full object-cover cursor-zoom-in"
              />
              {galleryImages[activePhotoIdx]?.caption && (
                <span className="absolute bottom-3 left-3 px-3 py-1 rounded-full bg-black/70 text-white text-xs">
                  {galleryImages[activePhotoIdx].caption}
                </span>
              )}
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                className="absolute bottom-3 right-3 px-3 py-1.5 rounded-lg bg-white/95 text-[#111111] text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Maximize2 size={13} />
                <span>Full Screen ({activePhotoIdx + 1}/{galleryImages.length})</span>
              </button>

              {galleryImages.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous photo"
                    onClick={() => setActivePhotoIdx((i) => (i - 1 + galleryImages.length) % galleryImages.length)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/90 text-[#111111] shadow cursor-pointer"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    type="button"
                    aria-label="Next photo"
                    onClick={() => setActivePhotoIdx((i) => (i + 1) % galleryImages.length)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/90 text-[#111111] shadow cursor-pointer"
                  >
                    <ChevronRight size={18} />
                  </button>
                </>
              )}
            </div>

            {galleryImages.length > 1 && (
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {galleryImages.map((img, idx) => (
                  <button
                    key={`${img.url}-${idx}`}
                    type="button"
                    onClick={() => setActivePhotoIdx(idx)}
                    className={`h-16 w-24 rounded-lg overflow-hidden shrink-0 border-2 transition-all cursor-pointer ${
                      idx === activePhotoIdx ? 'border-[#111111]' : 'border-transparent opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img src={img.url} alt={img.caption || `View ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </section>

      {/* Main Two-Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* C. PROPERTY OVERVIEW */}
          {overviewCards.length > 0 && (
            <section className="bg-white rounded-2xl border border-[#e6e6e6] p-6 space-y-4">
              <h2 className="text-xl font-heading font-normal text-[#111111]">Property Overview</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                {overviewCards.map((card) => {
                  const Icon = card.icon;
                  return (
                    <div key={card.label} className="p-3.5 rounded-xl bg-[#f8f9fa] border border-[#eeeeee] space-y-1">
                      <span className="text-[11px] text-[#666666] flex items-center gap-1.5">
                        <Icon size={13} className="text-[#1e6b3a]" />
                        {card.label}
                      </span>
                      <p className="text-sm font-semibold text-[#111111]">{card.value}</p>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* D. PROPERTY DESCRIPTION */}
          <section className="bg-white rounded-2xl border border-[#e6e6e6] p-6 space-y-4">
            <h2 className="text-xl font-heading font-normal text-[#111111]">About This Project</h2>
            {(property as any).overview && (
              <p className="text-sm text-[#333333] leading-relaxed">{(property as any).overview}</p>
            )}
            {property.description && (
              <p className="text-sm text-[#333333] leading-relaxed whitespace-pre-line">{property.description}</p>
            )}
            {(property as any).usp && (
              <div className="p-4 rounded-xl bg-[#eaf5ee] border border-[#bfddc9] text-xs text-[#10261a]">
                <strong className="block mb-1 font-semibold">Key Selling Points</strong>
                {(property as any).usp}
              </div>
            )}
            {property.address && (
              <p className="text-xs text-[#666666]">
                <strong className="text-[#111111]">Address:</strong> {property.address}
              </p>
            )}
          </section>

          {/* E. CONFIGURATIONS & PRICING */}
          {unitConfigs.length > 0 && (
            <section className="bg-white rounded-2xl border border-[#e6e6e6] p-6 space-y-4">
              <h2 className="text-xl font-heading font-normal text-[#111111]">Configurations & Pricing</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#e6e6e6] text-[#666666] uppercase text-[10px]">
                      <th className="py-2.5 pr-4">Configuration</th>
                      <th className="py-2.5 pr-4">Carpet / Built-up Area</th>
                      <th className="py-2.5 pr-4">Price</th>
                      <th className="py-2.5">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eeeeee]">
                    {unitConfigs.map((u, idx) => (
                      <tr key={idx} className="hover:bg-[#f8f9fa]">
                        <td className="py-3 pr-4 font-semibold text-[#111111]">{u.bhk || `Unit Plan ${idx + 1}`}</td>
                        <td className="py-3 pr-4 text-[#333333]">
                          {[u.carpet_area ? `Carpet: ${u.carpet_area}` : '', u.area ? `SBA: ${u.area}` : '']
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </td>
                        <td className="py-3 pr-4 font-semibold text-[#1e6b3a]">{u.price || property.asking_price || 'On request'}</td>
                        <td className="py-3 text-[#666666]">{u.facing || u.availability || 'Available'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* F. AMENITIES & FACILITIES */}
          {hasAnyAmenities && (
            <section className="bg-white rounded-2xl border border-[#e6e6e6] p-6 space-y-5">
              <h2 className="text-xl font-heading font-normal text-[#111111]">Amenities & Facilities</h2>

              {indoorList.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#666666] flex items-center gap-1.5">
                    <Dumbbell size={13} className="text-[#1e6b3a]" /> Indoor Amenities
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {indoorList.map((item) => (
                      <div key={item.name} className="p-3 rounded-xl bg-[#f8f9fa] border border-[#eeeeee] text-xs">
                        <p className="font-semibold text-[#111111]">{item.name}</p>
                        {item.detail && <p className="text-[#666666] mt-0.5">{item.detail}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {outdoorList.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#666666] flex items-center gap-1.5">
                    <Trees size={13} className="text-[#1e6b3a]" /> Outdoor & Lifestyle
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {outdoorList.map((item) => (
                      <div key={item.name} className="p-3 rounded-xl bg-[#f8f9fa] border border-[#eeeeee] text-xs">
                        <p className="font-semibold text-[#111111]">{item.name}</p>
                        {item.detail && <p className="text-[#666666] mt-0.5">{item.detail}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {safetyList.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#666666] flex items-center gap-1.5">
                    <Shield size={13} className="text-[#1e6b3a]" /> Safety & Security
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {safetyList.map((item) => (
                      <div key={item.name} className="p-3 rounded-xl bg-[#f8f9fa] border border-[#eeeeee] text-xs">
                        <p className="font-semibold text-[#111111]">{item.name}</p>
                        {item.detail && <p className="text-[#666666] mt-0.5">{item.detail}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {sustList.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#666666] flex items-center gap-1.5">
                    <Sparkles size={13} className="text-[#1e6b3a]" /> Sustainability
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {sustList.map((item) => (
                      <div key={item.name} className="p-3 rounded-xl bg-[#f8f9fa] border border-[#eeeeee] text-xs">
                        <p className="font-semibold text-[#111111]">{item.name}</p>
                        {item.detail && <p className="text-[#666666] mt-0.5">{item.detail}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(cycling?.trackLengthMeters || cycling?.bicycleParkingBays) && (
                <div className="p-3 rounded-xl bg-[#f8f9fa] border border-[#eeeeee] text-xs flex items-center gap-2">
                  <Bike size={15} className="text-[#1e6b3a]" />
                  <span>
                    <strong>Cycling & Mobility:</strong>{' '}
                    {cycling.trackLengthMeters ? `${cycling.trackLengthMeters} m track` : ''}{' '}
                    {cycling.bicycleParkingBays ? `· ${cycling.bicycleParkingBays} cycle bays` : ''}
                  </span>
                </div>
              )}

              {amenityTags.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {amenityTags.map((tag) => (
                    <span
                      key={tag}
                      className="px-3 py-1 rounded-full bg-[#f6f7f9] border border-[#e6e6e6] text-xs text-[#333333]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* G. LOCATION & CONNECTIVITY */}
          <section className="bg-white rounded-2xl border border-[#e6e6e6] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-xl font-heading font-normal text-[#111111]">Location & Connectivity</h2>
                <p className="text-xs text-[#666666]">
                  {property.locality}, {property.city}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMapConcernOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold cursor-pointer self-start sm:self-auto"
              >
                <AlertTriangle size={13} />
                <span>Report Map / Area Concern</span>
              </button>
            </div>

            {hasValidCoords ? (
              <div className="rounded-xl overflow-hidden border border-[#e6e6e6]">
                <div ref={mapContainerRef} style={{ height: '300px', width: '100%' }} className="z-0" />
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-[#f8f9fa] border border-dashed border-[#e6e6e6] text-xs text-[#666666]">
                Exact map coordinates have not been pinned for this project yet.
              </div>
            )}

            {neighborhoodPoints.length > 0 && (
              <div className="space-y-2 pt-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#666666]">Nearby Places</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {neighborhoodPoints.map((pt: any, idx: number) => (
                    <div key={idx} className="p-3 rounded-xl bg-[#f8f9fa] border border-[#eeeeee] text-xs flex items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[#111111]">{pt.name}</p>
                        <p className="text-[#666666] capitalize">{pt.category || pt.type || 'Landmark'}</p>
                      </div>
                      {pt.distance && <span className="font-mono text-[#1e6b3a] font-semibold">{pt.distance}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* H. DOCUMENTS & RESOURCES */}
          {documentItems.length > 0 && (
            <section className="bg-white rounded-2xl border border-[#e6e6e6] p-6 space-y-4">
              <h2 className="text-xl font-heading font-normal text-[#111111]">Documents & Project Resources</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {documentItems.map((doc, idx) => (
                  <a
                    key={`${doc.url}-${idx}`}
                    href={doc.url}
                    target="_blank"
                    rel="noreferrer"
                    className="p-3.5 rounded-xl bg-[#f8f9fa] border border-[#e6e6e6] hover:border-[#111111] flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText size={16} className="text-[#1e6b3a] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#111111] truncate">{doc.name}</p>
                        <p className="text-[10px] text-[#666666]">{doc.kind}</p>
                      </div>
                    </div>
                    <ExternalLink size={14} className="text-[#666666] shrink-0" />
                  </a>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* I. ENQUIRY / CONTACT BUILDER */}
        <aside ref={enquirySectionRef} className="lg:col-span-4 space-y-5 lg:sticky lg:top-24">
          <section className="bg-white rounded-2xl border border-[#e6e6e6] p-6 space-y-4">
            <div>
              <h2 className="text-lg font-heading font-normal text-[#111111]">Contact Builder</h2>
              <p className="text-xs text-[#666666] mt-0.5">
                Send an enquiry directly to {property.seller_name || 'the developer'}.
              </p>
            </div>

            {enquirySuccess && (
              <div className="p-3.5 rounded-xl bg-[#eaf5ee] border border-[#bfddc9] text-[#10261a] text-xs flex items-start gap-2">
                <CheckCircle2 size={16} className="text-[#1e6b3a] shrink-0 mt-0.5" />
                <span>{enquirySuccess}</span>
              </div>
            )}

            {enquiryError && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {enquiryError}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!enquiryMsg.trim()) {
                  setEnquiryError('Please enter your message.');
                  return;
                }
                enquiryMutation.mutate();
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-semibold text-[#333333] mb-1">Your Name</label>
                <input
                  type="text"
                  required
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#e6e6e6] text-xs bg-[#fcfcfc]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#333333] mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={buyerEmail}
                  onChange={(e) => setBuyerEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#e6e6e6] text-xs bg-[#fcfcfc]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#333333] mb-1">Phone Number</label>
                <input
                  type="tel"
                  value={buyerPhone}
                  onChange={(e) => setBuyerPhone(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2 rounded-xl border border-[#e6e6e6] text-xs bg-[#fcfcfc]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#333333] mb-1">Message</label>
                <textarea
                  rows={4}
                  required
                  value={enquiryMsg}
                  onChange={(e) => setEnquiryMsg(e.target.value)}
                  placeholder={`I'm interested in ${property.name}. Please share floor plans, availability, and site visit slots.`}
                  className="w-full px-3 py-2 rounded-xl border border-[#e6e6e6] text-xs bg-[#fcfcfc]"
                />
              </div>

              <button
                type="submit"
                disabled={enquiryMutation.isPending}
                className="w-full py-2.5 px-4 rounded-xl bg-[#111111] hover:bg-[#2a2a2a] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <Send size={14} />
                <span>{enquiryMutation.isPending ? 'Sending Enquiry...' : 'Submit Enquiry'}</span>
              </button>
            </form>
          </section>
        </aside>
      </div>

      {/* J. RELATED PROPERTIES */}
      {relatedProperties.length > 0 && (
        <section className="space-y-4 pt-4 border-t border-[#e6e6e6]">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-heading font-normal text-[#111111]">Related Properties</h2>
            <Link to="/customer/properties" className="text-xs font-semibold text-[#1e6b3a] hover:underline">
              Explore all →
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {relatedProperties.map((rel) => (
              <CustomerPropertyCard
                key={rel.id}
                property={rel}
                isSaved={savedIdSet.has(rel.id)}
                onToggleSave={(pid, e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  toggleSaveMutation.mutate(pid);
                }}
                saving={toggleSaveMutation.isPending}
              />
            ))}
          </div>
        </section>
      )}

      {/* Lightbox Modal */}
      {lightboxOpen && galleryImages[activePhotoIdx] && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            aria-label="Close full-screen viewer"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
          >
            <X size={22} />
          </button>
          <img
            src={galleryImages[activePhotoIdx].url}
            alt={galleryImages[activePhotoIdx].caption || property.name}
            className="max-h-[88vh] max-w-[92vw] object-contain rounded-lg"
          />
        </div>
      )}

      <ReportMapConcernModal
        isOpen={mapConcernOpen}
        onClose={() => setMapConcernOpen(false)}
        properties={[property]}
        defaultPropertyId={property.id}
        defaultIssueKind="area_concern"
      />
    </div>
  );
};
