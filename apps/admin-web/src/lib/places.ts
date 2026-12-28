export interface CourierPresenceInput {
  isOnline?: boolean;
  lastSeenAt?: { seconds: number } | null;
}

export type CourierPresenceState = 'LIVE' | 'STALE' | 'LOST' | 'OFFLINE';

export function getCourierPresence(
  c: CourierPresenceInput,
  nowMs: number = Date.now(),
): { state: CourierPresenceState; agoText: string } {
  const sec = c.lastSeenAt?.seconds;
  if (!sec) {
    return { state: c.isOnline ? 'STALE' : 'OFFLINE', agoText: 'Belum ada sinyal' };
  }
  const ageSec = Math.max(0, Math.floor((nowMs - sec * 1000) / 1000));
  const agoText =
    ageSec < 15
      ? 'Baru saja'
      : ageSec < 60
        ? `${ageSec} dtk lalu`
        : ageSec < 3600
          ? `${Math.floor(ageSec / 60)} mnt lalu`
          : `${Math.floor(ageSec / 3600)} jam lalu`;

  if (!c.isOnline) return { state: 'OFFLINE', agoText };
  if (ageSec <= 120) return { state: 'LIVE', agoText };
  if (ageSec <= 300) return { state: 'STALE', agoText };
  return { state: 'LOST', agoText };
}

export function isCourierTrulyOnline(
  c: CourierPresenceInput,
  nowMs: number = Date.now(),
): boolean {
  if (!c.isOnline) return false;
  return getCourierPresence(c, nowMs).state !== 'LOST';
}

export interface TrackerCourier {
  id: string;
  name: string;
  phone: string;
  vehicleType: 'MOTOR' | 'CAR';
  plate?: string;
  photoUrl?: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  isOnline: boolean;
  lastLat?: number | null;
  lastLng?: number | null;
  lastSeenAt?: { seconds: number } | null;
}

export type PlaceCategory = 'FOOD' | 'SHOP' | 'FUEL' | 'HEALTH' | 'OTHER';

export interface MapPlace {
  id: string;
  name: string;
  category: PlaceCategory;
  lat: number;
  lng: number;
  address?: string | null;
  source: 'custom' | 'osm';
}

export const PLACE_CATEGORY_META: Record<
  PlaceCategory,
  { label: string; emoji: string; color: string }
> = {
  FOOD: { label: 'Tempat Makan', emoji: '🍽️', color: '#ea580c' },
  SHOP: { label: 'Toko / Warung', emoji: '🛍️', color: '#2563eb' },
  FUEL: { label: 'SPBU', emoji: '⛽', color: '#0d9488' },
  HEALTH: { label: 'Kesehatan', emoji: '🏥', color: '#dc2626' },
  OTHER: { label: 'Lainnya', emoji: '📍', color: '#52525b' },
};
