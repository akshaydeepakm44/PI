export interface SavedCommuteAnchor {
  id: string;
  name: string;
  type: string;
  lat: number;
  lng: number;
  address?: string;
  road_distance_km?: number;
  straight_line_distance_km?: number;
  estimated_duration_mins?: number;
  tortuosity_ratio?: number;
  route_geometry?: [number, number][];
}

const STORAGE_KEY = 'hi_in_saved_commute_destinations';

export const DEFAULT_ANCHORS: SavedCommuteAnchor[] = [];

export const getSavedCommutes = (): SavedCommuteAnchor[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    return [];
  } catch (e) {
    console.error('Failed to read saved commutes:', e);
    return [];
  }
};

export const saveCustomCommute = (anchor: Omit<SavedCommuteAnchor, 'id'> & { id?: string }): SavedCommuteAnchor[] => {
  const current = getSavedCommutes();
  const exists = current.find(
    (c) => c.name.toLowerCase() === anchor.name.toLowerCase() ||
           (Math.abs(c.lat - anchor.lat) < 0.001 && Math.abs(c.lng - anchor.lng) < 0.001)
  );

  let updated: SavedCommuteAnchor[];
  if (exists) {
    updated = current.map((c) =>
      c.id === exists.id ? { ...c, ...anchor, id: exists.id } : c
    );
  } else {
    const newAnchor: SavedCommuteAnchor = {
      ...anchor,
      id: anchor.id || Date.now().toString()
    };
    updated = [newAnchor, ...current];
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new Event('commutes-updated'));
  } catch (e) {
    console.error('Failed to save commute destination:', e);
  }

  return updated;
};

export const removeCustomCommute = (id: string): SavedCommuteAnchor[] => {
  const current = getSavedCommutes();
  const updated = current.filter((c) => c.id !== id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new Event('commutes-updated'));
  } catch (e) {
    console.error('Failed to remove commute destination:', e);
  }
  return updated;
};
