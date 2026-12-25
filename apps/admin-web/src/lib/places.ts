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
