import { requestBrowserLocation } from '../components/ClientLocationQrCard';
import { clampStr, getApiUrl, hasApiBackend } from './format';

export interface SmartLocationValue {
  country: string;
  region: string;
  department: string;
  commune: string;
  quartier: string;
  city: string;
  address?: string;
  lat?: number;
  lng?: number;
}

const GLOBAL_LOCATION_KEY = 'shopconnect_saved_location';

function getUserLocationKey(uid?: string): string {
  return uid ? `shopconnect_saved_location_${uid}` : GLOBAL_LOCATION_KEY;
}

function sanitizeCoords(lat: unknown, lng: unknown): { lat: number; lng: number } | undefined {
  const nLat = typeof lat === 'number' ? lat : Number(lat);
  const nLng = typeof lng === 'number' ? lng : Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return undefined;
  if (nLat < -90 || nLat > 90 || nLng < -180 || nLng > 180) return undefined;
  return { lat: Number(nLat.toFixed(6)), lng: Number(nLng.toFixed(6)) };
}

export function normalizeSmartLocation(raw: Partial<SmartLocationValue>): SmartLocationValue {
  const country = clampStr(raw.country || '', 80);
  const region = clampStr(raw.region || '', 80);
  const department = clampStr(raw.department || '', 80);
  const commune = clampStr(raw.commune || '', 80);
  const quartier = clampStr(raw.quartier || '', 80);
  const city = clampStr(raw.city || commune || department || region || '', 80);
  const address = raw.address ? clampStr(raw.address, 200) : undefined;
  const coords = sanitizeCoords(raw.lat, raw.lng);
  return {
    country,
    region,
    department,
    commune,
    quartier,
    city,
    ...(address ? { address } : {}),
    ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
  };
}

export function loadSavedSmartLocation(uid?: string): SmartLocationValue | null {
  try {
    const rawStr =
      (uid ? localStorage.getItem(getUserLocationKey(uid)) : null) ||
      localStorage.getItem(GLOBAL_LOCATION_KEY);
    if (!rawStr) return null;
    const parsed = JSON.parse(rawStr) as Partial<SmartLocationValue>;
    if (!parsed || typeof parsed !== 'object') return null;
    const normalized = normalizeSmartLocation(parsed);
    if (!normalized.country && !normalized.region && !normalized.commune && !normalized.quartier && !normalized.city && normalized.lat === undefined) {
      return null;
    }
    return normalized;
  } catch {
    return null;
  }
}

export function saveSmartLocation(loc: SmartLocationValue, uid?: string): void {
  const clean = normalizeSmartLocation(loc);
  try {
    const serialized = JSON.stringify(clean);
    localStorage.setItem(GLOBAL_LOCATION_KEY, serialized);
    if (uid) {
      localStorage.setItem(getUserLocationKey(uid), serialized);
      if (typeof clean.lat === 'number' && typeof clean.lng === 'number') {
        localStorage.setItem(
          `shopconnect_client_geo_${uid}`,
          JSON.stringify({ lat: clean.lat, lng: clean.lng }),
        );
      }
    }
  } catch {
    // Ignore quota / privacy mode storage errors
  }
}

export function formatLocationSummary(loc: Partial<SmartLocationValue>): string {
  const parts: string[] = [];
  const pushUnique = (val?: string) => {
    const trimmed = (val || '').trim();
    if (!trimmed) return;
    const lower = trimmed.toLowerCase();
    if (!parts.some((p) => p.toLowerCase() === lower)) {
      parts.push(trimmed);
    }
  };
  pushUnique(loc.quartier);
  pushUnique(loc.commune || loc.city);
  pushUnique(loc.region);
  pushUnique(loc.country);
  return parts.join(', ');
}

function pickAddrField(addr: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = addr[key];
    if (typeof val === 'string' && val.trim()) {
      return clampStr(val.trim(), 80);
    }
  }
  return '';
}

async function fetchNominatimDirect(lat: number, lng: number): Promise<SmartLocationValue> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 6500);
  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('lat', lat.toFixed(6));
    url.searchParams.set('lon', lng.toFixed(6));
    url.searchParams.set('zoom', '18');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('accept-language', 'fr');
    const resp = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      throw new Error('Impossible d’identifier l’adresse automatiquement.');
    }
    const payload = (await resp.json()) as {
      display_name?: unknown;
      address?: Record<string, unknown>;
    };
    const addr = payload?.address && typeof payload.address === 'object' ? payload.address : {};
    const country = pickAddrField(addr, ['country']);
    const region = pickAddrField(addr, ['state', 'region', 'province']);
    const department = pickAddrField(addr, ['county', 'state_district', 'district']);
    const commune = pickAddrField(addr, ['city', 'town', 'municipality', 'city_district', 'village']);
    const quartier = pickAddrField(addr, ['suburb', 'neighbourhood', 'quarter', 'hamlet', 'residential']);
    const city = commune || region || '';
    const address = typeof payload?.display_name === 'string' ? clampStr(payload.display_name, 200) : undefined;
    return normalizeSmartLocation({ country, region, department, commune, quartier, city, address, lat, lng });
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function reverseGeocodeCoords(lat: number, lng: number): Promise<SmartLocationValue> {
  const cleanCoords = sanitizeCoords(lat, lng);
  if (!cleanCoords) {
    throw new Error('Coordonnées GPS invalides.');
  }

  if (hasApiBackend()) {
    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 7000);
      try {
        const resp = await fetch(
          getApiUrl(`/api/geocode/reverse?lat=${encodeURIComponent(cleanCoords.lat)}&lng=${encodeURIComponent(cleanCoords.lng)}`),
          { signal: controller.signal },
        );
        if (resp.ok) {
          const data = (await resp.json()) as Partial<SmartLocationValue>;
          return normalizeSmartLocation({ ...data, lat: cleanCoords.lat, lng: cleanCoords.lng });
        }
      } finally {
        window.clearTimeout(timeoutId);
      }
    } catch {
      // Fall through to direct OpenStreetMap Nominatim lookup
    }
  }

  return fetchNominatimDirect(cleanCoords.lat, cleanCoords.lng);
}

export async function detectCurrentLocation(): Promise<{
  location: SmartLocationValue;
  reverseGeocoded: boolean;
}> {
  const coords = await requestBrowserLocation();
  const safeLat = Number(coords.lat.toFixed(6));
  const safeLng = Number(coords.lng.toFixed(6));
  try {
    const resolved = await reverseGeocodeCoords(safeLat, safeLng);
    return { location: resolved, reverseGeocoded: true };
  } catch {
    return {
      location: normalizeSmartLocation({
        country: '',
        region: '',
        department: '',
        commune: '',
        quartier: '',
        city: '',
        lat: safeLat,
        lng: safeLng,
      }),
      reverseGeocoded: false,
    };
  }
}
