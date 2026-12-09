import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import L from 'leaflet';
import {
  Search,
  LayoutGrid,
  List,
  Map as MapIcon,
  SlidersHorizontal,
  MessageSquare,
  RotateCcw,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { propertyApi, wishlistApi, enquiryApi } from '../../services/api';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Badge } from '../../components/common/Badge';
import { CustomerPropertyCard } from '../../components/customer/CustomerPropertyCard';

const PAGE_SIZE = 9;

function parsePriceToLakhs(prop: any): number | null {
  if (typeof prop.total_price === 'number' && prop.total_price > 0) {
    return prop.total_price / 100000;
  }
  const raw = String(prop.asking_price || '').toLowerCase();
  if (!raw) return null;
  const crMatch = raw.match(/(\d+(?:\.\d+)?)\s*cr/);
  if (crMatch) return parseFloat(crMatch[1]) * 100;
  const lMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:l|lac|lakh)/);
  if (lMatch) return parseFloat(lMatch[1]);
  return null;
}

export const CustomerPropertiesPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [localityFilter, setLocalityFilter] = useState(searchParams.get('locality') || 'All');
  const [typeFilter, setTypeFilter] = useState<string>('All');
  const [bhkFilter, setBhkFilter] = useState<string>('All');
  const [budgetFilter, setBudgetFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'newest' | 'price-asc' | 'price-desc' | 'views'>('newest');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showMapPanel, setShowMapPanel] = useState<boolean>(true);
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null) setSearch(q);
  }, [searchParams]);

  const {
    data: properties = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['customer-explore-properties'],
    queryFn: () => propertyApi.getProperties(),
  });

  const { data: wishlist = [] } = useQuery({
    queryKey: ['user-wishlist'],
    queryFn: () => wishlistApi.getWishlist(),
  });

  const { data: enquiries = [] } = useQuery({
    queryKey: ['buyer-enquiries'],
    queryFn: () => enquiryApi.getBuyerEnquiries(),
  });

  const savedIdSet = useMemo(() => {
    const ids = new Set<number>();
    wishlist.forEach((w: any) => {
      const pid = w.property?.id || w.property_id;
      if (pid) ids.add(pid);
    });
    return ids;
  }, [wishlist]);

  const toggleSaveMutation = useMutation({
    mutationFn: async (propertyId: number) => {
      if (savedIdSet.has(propertyId)) {
        await wishlistApi.removeFromWishlist(propertyId);
      } else {
        await wishlistApi.addToWishlist(propertyId);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['user-wishlist'] });
    },
  });

  const handleToggleSave = (propertyId: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    toggleSaveMutation.mutate(propertyId);
  };

  const localities = useMemo(() => {
    const set = new Set<string>();
    properties.forEach((p) => {
      if (p.locality) set.add(p.locality);
    });
    return ['All', ...Array.from(set).sort()];
  }, [properties]);

  const filteredProperties = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = properties.filter((p) => {
      if (q) {
        const hay = `${p.name} ${p.locality} ${p.city} ${p.seller_name} ${p.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (localityFilter !== 'All' && p.locality?.toLowerCase() !== localityFilter.toLowerCase()) {
        return false;
      }
      if (typeFilter !== 'All' && p.property_type !== typeFilter) {
        return false;
      }
      if (statusFilter !== 'All') {
        const st = (p.construction_status || '').toLowerCase();
        if (statusFilter === 'ready' && !st.includes('ready')) return false;
        if (statusFilter === 'under_construction' && !st.includes('under')) return false;
      }
      if (bhkFilter !== 'All') {
        const unitConfigs: any[] = Array.isArray(p.modules_data?.unit_configurations)
          ? p.modules_data.unit_configurations
          : [];
        const hasBhk = unitConfigs.some((u) => {
          const m = String(u?.bhk || '').match(/(\d+)/);
          if (!m) return false;
          const num = parseInt(m[1], 10);
          return bhkFilter === '4+' ? num >= 4 : String(num) === bhkFilter;
        });
        if (!hasBhk) return false;
      }
      if (budgetFilter !== 'All') {
        const lakhs = parsePriceToLakhs(p);
        if (lakhs === null) return false;
        if (budgetFilter === 'under_75' && lakhs >= 75) return false;
        if (budgetFilter === '75_150' && (lakhs < 75 || lakhs > 150)) return false;
        if (budgetFilter === '150_300' && (lakhs < 150 || lakhs > 300)) return false;
        if (budgetFilter === '300_plus' && lakhs < 300) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'price-asc') {
        return (parsePriceToLakhs(a) ?? Number.MAX_SAFE_INTEGER) - (parsePriceToLakhs(b) ?? Number.MAX_SAFE_INTEGER);
      }
      if (sortBy === 'price-desc') {
        return (parsePriceToLakhs(b) ?? -1) - (parsePriceToLakhs(a) ?? -1);
      }
      if (sortBy === 'views') {
        return (b.views_count || 0) - (a.views_count || 0);
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [properties, search, localityFilter, typeFilter, statusFilter, bhkFilter, budgetFilter, sortBy]);

  const visibleProperties = useMemo(
    () => filteredProperties.slice(0, visibleCount),
    [filteredProperties, visibleCount]
  );

  // Render interactive mini-map in right rail when Map View is active
  useEffect(() => {
    if (!showMapPanel || !mapContainerRef.current) return;

    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
    }

    const validMarkers = filteredProperties.filter(
      (p) =>
        typeof p.latitude === 'number' &&
        typeof p.longitude === 'number' &&
        !isNaN(p.latitude) &&
        !isNaN(p.longitude) &&
        !(p.latitude === 0 && p.longitude === 0)
    );

    const centerLat = validMarkers[0]?.latitude ?? 17.44;
    const centerLng = validMarkers[0]?.longitude ?? 78.38;

    const map = L.map(mapContainerRef.current, {
      center: [centerLat, centerLng],
      zoom: 11,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 18,
    }).addTo(map);

    validMarkers.forEach((p) => {
      const icon = L.divIcon({
        className: 'customer-mini-pin',
        html: `<div style="background:#111111;color:#fff;padding:3px 8px;border-radius:12px;font-size:10px;font-weight:600;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.25);white-space:nowrap">${p.asking_price || p.name}</div>`,
        iconSize: [110, 24],
        iconAnchor: [55, 12],
      });
      const marker = L.marker([p.latitude, p.longitude], { icon }).addTo(map);
      marker.on('click', () => navigate(`/customer/properties/${p.id}`));
      marker.bindTooltip(`${p.name} · ${p.locality}`);
    });

    if (validMarkers.length > 1) {
      const bounds = L.latLngBounds(validMarkers.map((p) => [p.latitude, p.longitude]));
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 13 });
    }

    mapInstanceRef.current = map;
    setTimeout(() => map.invalidateSize(), 150);

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [showMapPanel, filteredProperties, navigate]);

  const resetFilters = () => {
    setSearch('');
    setLocalityFilter('All');
    setTypeFilter('All');
    setBhkFilter('All');
    setBudgetFilter('All');
    setStatusFilter('All');
    setSortBy('newest');
    setVisibleCount(PAGE_SIZE);
  };

  if (isLoading) {
    return <LoadingSpinner message="Loading verified properties..." />;
  }

  if (isError) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
        <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
        <h2 className="text-lg font-heading text-[#111111]">Could not load properties</h2>
        <p className="text-xs text-[#666666]">Please check your connection and try again.</p>
        <button
          type="button"
          onClick={() => refetch()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#111111] text-white text-xs font-semibold cursor-pointer"
        >
          <RefreshCw size={13} /> Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header + Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-heading font-normal text-[#111111]">
            Showing {filteredProperties.length} {filteredProperties.length === 1 ? 'Property' : 'Properties'}
          </h1>
          <p className="text-xs text-[#666666]">
            {localityFilter === 'All' ? 'All verified locations' : `Filtered by ${localityFilter}`}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center rounded-xl border border-[#e6e6e6] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                viewMode === 'grid' ? 'bg-[#111111] text-white' : 'text-[#666666] hover:text-[#111111]'
              }`}
            >
              <LayoutGrid size={15} />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                viewMode === 'list' ? 'bg-[#111111] text-white' : 'text-[#666666] hover:text-[#111111]'
              }`}
            >
              <List size={15} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowMapPanel((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
              showMapPanel
                ? 'bg-[#111111] text-white border-[#111111]'
                : 'bg-white text-[#111111] border-[#e6e6e6] hover:bg-[#f2f2f2]'
            }`}
          >
            <MapIcon size={14} />
            <span>Map View</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-[#e6e6e6] p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#767676]" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Search name, builder, locality..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#f6f7f9] border border-[#e6e6e6] text-xs text-[#111111] focus:outline-none focus:bg-white focus:border-[#111111]"
            />
          </div>

          <select
            aria-label="Filter by locality"
            value={localityFilter}
            onChange={(e) => {
              setLocalityFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            className="px-3 py-2 rounded-xl border border-[#e6e6e6] bg-white text-xs font-medium text-[#111111]"
          >
            {localities.map((loc) => (
              <option key={loc} value={loc}>
                {loc === 'All' ? 'Location: All' : loc}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by property type"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            className="px-3 py-2 rounded-xl border border-[#e6e6e6] bg-white text-xs font-medium text-[#111111]"
          >
            <option value="All">Property Type: All</option>
            <option value="apartment">Apartment</option>
            <option value="villa">Villa</option>
            <option value="residential_plot">Residential Plot</option>
            <option value="commercial">Commercial</option>
          </select>

          <select
            aria-label="Filter by BHK"
            value={bhkFilter}
            onChange={(e) => {
              setBhkFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            className="px-3 py-2 rounded-xl border border-[#e6e6e6] bg-white text-xs font-medium text-[#111111]"
          >
            <option value="All">BHK: All</option>
            <option value="1">1 BHK</option>
            <option value="2">2 BHK</option>
            <option value="3">3 BHK</option>
            <option value="4+">4+ BHK</option>
          </select>

          <select
            aria-label="Filter by budget"
            value={budgetFilter}
            onChange={(e) => {
              setBudgetFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            className="px-3 py-2 rounded-xl border border-[#e6e6e6] bg-white text-xs font-medium text-[#111111]"
          >
            <option value="All">Budget: Any</option>
            <option value="under_75">Under ₹75 L</option>
            <option value="75_150">₹75 L – ₹1.5 Cr</option>
            <option value="150_300">₹1.5 Cr – ₹3 Cr</option>
            <option value="300_plus">Above ₹3 Cr</option>
          </select>

          <select
            aria-label="Filter by possession status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            className="px-3 py-2 rounded-xl border border-[#e6e6e6] bg-white text-xs font-medium text-[#111111]"
          >
            <option value="All">Status: All</option>
            <option value="ready">Ready to Move</option>
            <option value="under_construction">Under Construction</option>
          </select>

          <select
            aria-label="Sort properties"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="px-3 py-2 rounded-xl border border-[#e6e6e6] bg-white text-xs font-medium text-[#111111]"
          >
            <option value="newest">Sort: Newest</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
            <option value="views">Most Popular</option>
          </select>

          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#e6e6e6] text-xs font-medium text-[#666666] hover:text-[#111111] hover:bg-[#f7f7f7] cursor-pointer"
          >
            <RotateCcw size={12} />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Main Grid + Right Rail */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className={showMapPanel ? 'xl:col-span-8 space-y-5' : 'xl:col-span-12 space-y-5'}>
          {visibleProperties.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#e6e6e6] p-12 text-center space-y-3">
              <SlidersHorizontal className="w-8 h-8 text-[#949494] mx-auto" />
              <h2 className="text-lg font-heading text-[#111111]">No matching properties found</h2>
              <p className="text-xs text-[#666666]">Try clearing one or more filters to see all available projects.</p>
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-2 rounded-xl bg-[#111111] text-white text-xs font-semibold cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <>
              <div
                className={
                  viewMode === 'list'
                    ? 'space-y-4'
                    : showMapPanel
                    ? 'grid grid-cols-1 md:grid-cols-2 gap-4'
                    : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5'
                }
              >
                {visibleProperties.map((prop) => (
                  <CustomerPropertyCard
                    key={prop.id}
                    property={prop}
                    isSaved={savedIdSet.has(prop.id)}
                    onToggleSave={handleToggleSave}
                    saving={toggleSaveMutation.isPending}
                    viewMode={viewMode}
                  />
                ))}
              </div>

              {visibleCount < filteredProperties.length && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                    className="px-6 py-2.5 rounded-xl border border-[#e6e6e6] bg-white hover:bg-[#f2f2f2] text-xs font-semibold text-[#111111] cursor-pointer"
                  >
                    Load more ({filteredProperties.length - visibleCount} remaining)
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Right Contextual Rail: Recent Enquiries + Live Map View */}
        {showMapPanel && (
          <aside className="xl:col-span-4 space-y-5 sticky top-24">
            <section className="bg-white rounded-2xl border border-[#e6e6e6] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-heading font-normal text-[#111111] flex items-center gap-1.5">
                  <MessageSquare size={15} className="text-[#1e6b3a]" />
                  <span>Recent Enquiries</span>
                </h2>
                <Link to="/customer/enquiries" className="text-[11px] font-semibold text-[#1e6b3a] hover:underline">
                  View all
                </Link>
              </div>
              {enquiries.length === 0 ? (
                <p className="text-xs text-[#666666] py-2">No enquiries yet.</p>
              ) : (
                <div className="space-y-2">
                  {enquiries.slice(0, 3).map((enq: any) => (
                    <Link
                      key={enq.id}
                      to={`/customer/properties/${enq.property_id}`}
                      className="block p-2.5 rounded-xl bg-[#f8f9fa] border border-[#eeeeee] hover:border-[#111111]/30 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#111111] truncate">
                          {enq.property_name || `Property #${enq.property_id}`}
                        </span>
                        <Badge variant={enq.seller_reply ? 'verified' : 'warn'} className="text-[9px]">
                          {enq.seller_reply ? 'Replied' : enq.status}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-[#666666] mt-0.5 truncate">
                        {enq.seller_reply || enq.message}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white rounded-2xl border border-[#e6e6e6] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#eeeeee] flex items-center justify-between">
                <h2 className="text-sm font-heading font-normal text-[#111111]">Map View</h2>
                <Link to="/buyer/map" className="text-[11px] font-semibold text-[#1e6b3a] hover:underline">
                  Full map →
                </Link>
              </div>
              <div ref={mapContainerRef} style={{ height: '320px', width: '100%' }} className="z-0" />
            </section>
          </aside>
        )}
      </div>
    </div>
  );
};
