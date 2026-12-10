export interface ResolvedPhoto {
  url: string;
  medium_url?: string;
  thumb_url?: string;
  caption?: string;
}

function pushPhoto(
  out: ResolvedPhoto[],
  seen: Set<string>,
  raw: any,
  fallbackCaption?: string
): void {
  if (!raw) return;
  if (typeof raw === 'string') {
    const url = raw.trim();
    if (!url || seen.has(url)) return;
    seen.add(url);
    out.push({ url, caption: fallbackCaption });
    return;
  }
  if (typeof raw === 'object') {
    const url = String(raw.url || raw.medium_url || raw.thumb_url || '').trim();
    if (!url || seen.has(url)) return;
    seen.add(url);
    out.push({
      url,
      medium_url: raw.medium_url ? String(raw.medium_url) : undefined,
      thumb_url: raw.thumb_url ? String(raw.thumb_url) : undefined,
      caption: raw.caption || raw.alt || raw.filename || fallbackCaption,
    });
  }
}

/**
 * Extract all available photos for a property from:
 * 1. property.photos / published_snapshot.photos
 * 2. property.cover_image / published_snapshot.cover_image
 * 3. modules_data.media_slots (tower_site, open_space, amenity, master_plan, offer)
 * 4. property.site_plan_url / published_snapshot.site_plan_url
 */
export function extractPropertyPhotos(property: any): ResolvedPhoto[] {
  if (!property || typeof property !== 'object') return [];
  const out: ResolvedPhoto[] = [];
  const seen = new Set<string>();
  const snap = property.published_snapshot && typeof property.published_snapshot === 'object'
    ? property.published_snapshot
    : null;

  const photoLists = [property.photos, snap?.photos];
  for (const list of photoLists) {
    if (Array.isArray(list)) {
      list.forEach((item) => pushPhoto(out, seen, item));
    }
  }

  pushPhoto(out, seen, property.cover_image, 'Cover');
  pushPhoto(out, seen, snap?.cover_image, 'Cover');

  const slotContainers = [property.modules_data?.media_slots, snap?.modules_data?.media_slots];
  const slotKeys = [
    ['tower_site_images', 'Tower & Site'],
    ['open_space_images', 'Open Space'],
    ['amenity_images', 'Amenity'],
    ['master_plan_images', 'Master Plan'],
    ['offer_images', 'Offer'],
  ] as const;

  for (const slots of slotContainers) {
    if (!slots || typeof slots !== 'object') continue;
    for (const [key, label] of slotKeys) {
      const arr = (slots as Record<string, any>)[key];
      if (Array.isArray(arr)) {
        arr.forEach((item) => pushPhoto(out, seen, item, label));
      }
    }
  }

  const masterPlanImgs = property.modules_data?.master_plan?.images || snap?.modules_data?.master_plan?.images;
  if (Array.isArray(masterPlanImgs)) {
    masterPlanImgs.forEach((item: any) => pushPhoto(out, seen, item, 'Master Plan'));
  }

  pushPhoto(out, seen, property.site_plan_url, 'Site / Master Plan');
  pushPhoto(out, seen, snap?.site_plan_url, 'Site / Master Plan');

  return out;
}

export function getPropertyCoverPhoto(property: any): string | null {
  const photos = extractPropertyPhotos(property);
  return photos.length > 0 ? photos[0].url : null;
}
