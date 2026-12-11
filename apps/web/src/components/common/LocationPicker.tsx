import React, { useEffect, useId, useRef, useState } from 'react';
import L from 'leaflet';
import { MapPin, Navigation, Search, CheckCircle2, Loader2 } from 'lucide-react';
import { geocodingApi } from '../../services/api';

export interface LocationValue {
  latitude: number | null;
  longitude: number | null;
  address: string;
  city?: string;
  locality?: string;
  confirmed?: boolean;
}

interface LocationPickerProps {
  label?: string;
  value: LocationValue;
  onChange: (next: LocationValue) => void;
  height?: string;
  extraMarkers?: Array<{
    name: string;
    category: string;
    latitude: number;
    longitude: number;
  }>;
  showDistanceRings?: boolean;
  biasLat?: number | null;
  biasLon?: number | null;
}

const _AUTOCOMPLETE_CACHE = new Map<string, { attribution: string; results: any[] }>();

function parseCoordinateQuery(input: string): { latitude: number; longitude: number } | null {
  const m = input
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*°?\s*([NS])?\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*°?\s*([EW])?$/i);
  if (!m) return null;
  let lat = parseFloat(m[1]);
  let lng = parseFloat(m[3]);
  if (m[2]?.toUpperCase() === 'S') lat = -Math.abs(lat);
  if (m[4]?.toUpperCase() === 'W') lng = -Math.abs(lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return null;
  }
  return { latitude: lat, longitude: lng };
}

export const LocationPicker: React.FC<LocationPickerProps> = ({
  label = 'Choose location on map',
  value,
  onChange,
  height = '280px',
  extraMarkers = [],
  showDistanceRings = false,
  biasLat = null,
  biasLon = null,
}) => {
  const listboxId = useId();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [attribution, setAttribution] = useState('Search suggestions by Photon / OpenStreetMap contributors');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [needsPinConfirm, setNeedsPinConfirm] = useState(false);
  const [mapVisible, setMapVisible] = useState(true);

  const hasCoords = value.latitude != null && value.longitude != null && (value.latitude !== 0 || value.longitude !== 0);

  // Debounced 400ms autocomplete with min 3 chars, AbortController, and cache
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      setOpen(false);
      return;
    }

    const cacheKey = trimmed.toLowerCase();
    const cached = _AUTOCOMPLETE_CACHE.get(cacheKey);
    if (cached) {
      setSuggestions(cached.results);
      if (cached.attribution) setAttribution(cached.attribution);
      setOpen(cached.results.length > 0);
      setActiveIndex(-1);
      return;
    }

    const timer = window.setTimeout(async () => {
      if (abortRef.current) abortRef.current.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setSearching(true);
      try {
        const parsedCoords = parseCoordinateQuery(trimmed);
        if (parsedCoords) {
          let label = `Coordinates (${parsedCoords.latitude.toFixed(4)}, ${parsedCoords.longitude.toFixed(4)})`;
          let city: string | undefined;
          let locality: string | undefined;
          let state: string | undefined;
          try {
            const rev = await geocodingApi.reverseGeocode(parsedCoords.latitude, parsedCoords.longitude);
            if (rev?.address?.label) label = rev.address.label;
            city = rev?.address?.city || rev?.address?.county;
            locality = rev?.address?.locality || rev?.address?.neighbourhood || rev?.address?.suburb;
            state = rev?.address?.state;
          } catch {
            /* keep coordinate label fallback */
          }
          const items: any[] = [
            {
              label,
              latitude: parsedCoords.latitude,
              longitude: parsedCoords.longitude,
              city,
              locality,
              state,
              source: 'coordinates',
            },
          ];
          _AUTOCOMPLETE_CACHE.set(cacheKey, { attribution: 'Map © OpenStreetMap contributors', results: items });
          setSuggestions(items);
          setOpen(true);
          setActiveIndex(0);
          return;
        }
        const bLat = biasLat ?? value.latitude ?? 17.6868;
        const bLon = biasLon ?? value.longitude ?? 83.2185;
        const res = await geocodingApi.autocomplete(trimmed, 6, ctrl.signal, bLat, bLon);
        const items = Array.isArray(res?.results) ? res.results : [];
        if (res?.attribution) setAttribution(res.attribution);
        _AUTOCOMPLETE_CACHE.set(cacheKey, { attribution: res?.attribution || '', results: items });
        setSuggestions(items);
        setOpen(items.length > 0);
        setActiveIndex(-1);
      } catch (err: any) {
        if (err?.name !== 'CanceledError' && err?.name !== 'AbortError') {
          setSuggestions([]);
        }
      } finally {
        setSearching(false);
      }
    }, 400);

    return () => window.clearTimeout(timer);
  }, [query]);

  // Initialize Leaflet map only when shown
  useEffect(() => {
    if (!mapVisible || !mapContainerRef.current) return;
    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const centerLat = hasCoords ? Number(value.latitude) : 20.5937;
    const centerLon = hasCoords ? Number(value.longitude) : 78.9629;
    const map = L.map(mapContainerRef.current, {
      center: [centerLat, centerLon],
      zoom: hasCoords ? 14 : 5,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    if (hasCoords) {
      const marker = L.marker([centerLat, centerLon], { draggable: true }).addTo(map);
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        handlePinUpdate(pos.lat, pos.lng);
      });
      markerRef.current = marker;

      if (showDistanceRings) {
        [500, 1000, 2000].forEach((radius) => {
          L.circle([centerLat, centerLon], { radius, color: '#2563eb', weight: 1, fillOpacity: 0.04 }).addTo(map);
        });
      }
    }

    extraMarkers.forEach((pt) => {
      L.circleMarker([pt.latitude, pt.longitude], {
        radius: 6,
        color: '#0f766e',
        fillColor: '#14b8a6',
        fillOpacity: 0.85,
      })
        .bindPopup(`${pt.name} (${pt.category})`)
        .addTo(map);
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      handlePinUpdate(e.latlng.lat, e.latlng.lng);
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [mapVisible, value.latitude, value.longitude, extraMarkers.length, showDistanceRings]);

  const handlePinUpdate = async (lat: number, lng: number, accuracyM?: number) => {
    setGeoError(null);
    let addr = value.address;
    let city = value.city;
    let locality = value.locality;
    try {
      const rev = await geocodingApi.reverseGeocode(lat, lng);
      if (rev?.display_name) {
        addr = rev.display_name;
        city = rev.address?.city || city;
        locality = rev.address?.locality || rev.address?.suburb || locality;
      }
    } catch {
      // Keep existing address text if reverse lookup fails
    }

    if (mapRef.current && accuracyM && accuracyM > 0) {
      if (accuracyCircleRef.current) accuracyCircleRef.current.remove();
      accuracyCircleRef.current = L.circle([lat, lng], {
        radius: accuracyM,
        color: '#0284c7',
        fillOpacity: 0.12,
      }).addTo(mapRef.current);
    }

    onChange({
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lng.toFixed(6)),
      address: addr || 'Pinned location',
      city,
      locality,
      confirmed: !accuracyM,
    });
  };

  const selectSuggestion = (item: any) => {
    setQuery(item.display_name || item.name || '');
    setOpen(false);
    setSuggestions([]);
    setNeedsPinConfirm(false);
    onChange({
      latitude: Number(item.latitude),
      longitude: Number(item.longitude),
      address: item.display_name || item.name || '',
      city: item.city || value.city,
      locality: item.locality || value.locality,
      confirmed: true,
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      selectSuggestion(suggestions[activeIndex]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const handleUseCurrentLocation = () => {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError('Browser geolocation is not available in this browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        setLocating(false);
        setNeedsPinConfirm(true);
        await handlePinUpdate(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
      },
      (err) => {
        setLocating(false);
        if (err.code === 1) {
          setGeoError('Location permission denied. Please search or click on the map instead.');
        } else if (err.code === 3) {
          setGeoError('Location request timed out. Please try again or search an address.');
        } else {
          setGeoError('Your current location is unavailable. Please search or click on the map.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="space-y-3" data-testid="location-picker">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <span className="text-xs font-semibold text-[#333]">{label}</span>
        <div className="flex items-center gap-2">
          {hasCoords && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-semibold">
              <CheckCircle2 size={12} /> Location set
            </span>
          )}
          <button
            type="button"
            onClick={() => setMapVisible((v) => !v)}
            className="text-[11px] text-slate-600 underline cursor-pointer"
          >
            {mapVisible ? 'Hide map' : 'Show map'}
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2 relative z-[2000]">
        <div className="relative flex-1 z-[2000]">
          <div className="flex items-center border border-[#ddd] rounded-lg bg-white px-2.5">
            <Search size={14} className="text-slate-400 mr-2 shrink-0" />
            <input
              type="text"
              role="combobox"
              aria-label={label}
              aria-expanded={open}
              aria-controls={listboxId}
              aria-activedescendant={activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Search address, locality, or landmark (min 3 chars)..."
              className="w-full py-2 text-xs focus:outline-none"
            />
            {searching && <Loader2 size={14} className="animate-spin text-slate-400" />}
          </div>

          <div className="sr-only" aria-live="polite">
            {suggestions.length > 0 ? `${suggestions.length} location suggestions available` : ''}
          </div>

          {open && suggestions.length > 0 && (
            <ul
              id={listboxId}
              role="listbox"
              className="absolute left-0 right-0 z-[2000] mt-1 w-full bg-white border border-[#ddd] rounded-lg shadow-xl max-h-56 overflow-y-auto text-xs"
            >
              {suggestions.map((s, idx) => (
                <li
                  key={`${s.latitude}-${s.longitude}-${idx}`}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={idx === activeIndex}
                  onMouseDown={(e) => { e.preventDefault(); selectSuggestion(s); }}
                  className={`px-3 py-2 cursor-pointer flex items-start gap-2 ${
                    idx === activeIndex ? 'bg-blue-50 text-blue-900' : 'hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <MapPin size={13} className="mt-0.5 text-slate-400 shrink-0" />
                  <span>{s.display_name || s.name}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <button
          type="button"
          onClick={handleUseCurrentLocation}
          disabled={locating}
          className="px-3 py-2 rounded-lg border border-[#ddd] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <Navigation size={13} />
          <span>{locating ? 'Locating…' : 'Use my current location'}</span>
        </button>
      </div>

      {geoError && (
        <div role="alert" className="p-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {geoError}
        </div>
      )}

      {needsPinConfirm && hasCoords && (
        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-between text-xs text-amber-900">
          <span>Pin placed from your current location. Adjust if needed and confirm.</span>
          <button
            type="button"
            onClick={() => {
              setNeedsPinConfirm(false);
              onChange({ ...value, confirmed: true });
            }}
            className="px-2.5 py-1 rounded bg-amber-800 text-white font-semibold cursor-pointer"
          >
            Confirm pin
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-start relative z-0 isolate">
        {mapVisible && (
          <div className="lg:col-span-2 rounded-xl overflow-hidden border border-[#ddd] relative z-0 isolate" style={{ height }}>
            <div ref={mapContainerRef} className="w-full h-full" />
          </div>
        )}
        <div className="p-3 rounded-xl border border-[#e5e5e5] bg-[#fafafa] text-xs space-y-1.5">
          <div className="font-semibold text-slate-800">Selected Location</div>
          <p className="text-slate-600">{value.address || 'Click on the map or search above to set the pin.'}</p>
          <p className="text-[10px] text-slate-400">{attribution} · Map © OpenStreetMap contributors</p>
        </div>
      </div>
    </div>
  );
};
