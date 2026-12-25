export interface LatLng {
  lat: number;
  lng: number;
}

export const rupiah = (n: number) =>
  'Rp' + Math.round(n).toLocaleString('id-ID', { maximumFractionDigits: 0 });

export const VEHICLE_LABEL: Record<string, string> = { MOTOR: 'Motor', CAR: 'Mobil' };
export const ZONE_CLASS_LABEL: Record<string, string> = {
  CITY: 'Dalam Kota',
  OUTSIDE: 'Luar Kota',
  CUSTOM: 'Tarif Custom',
};

/** Normalisasi nomor HP Indonesia ke format 628xxxx. */
export function normalizePhone(raw: string): string {
  let p = raw.replace(/[^0-9]/g, '');
  if (p.startsWith('0')) p = '62' + p.slice(1);
  else if (p.startsWith('8')) p = '62' + p;
  return p;
}

/** Konversi nomor HP kurir menjadi email internal Firebase Auth. */
export function phoneToCourierEmail(phone: string): string {
  return `${normalizePhone(phone)}@kurir.gastech.my.id`;
}

/** Komisi platform dibulatkan ke rupiah terdekat. */
export function calcCommission(fare: number, percent: number): number {
  return Math.round((fare * percent) / 100);
}

/** Cek apakah titik berada di dalam polygon [{lat, lng}, ...]. */
export function pointInPolygon(lat: number, lng: number, polygon: LatLng[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lng;
    const yi = polygon[i].lat;
    const xj = polygon[j].lng;
    const yj = polygon[j].lat;
    const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Jarak garis lurus (km). */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Ambil koordinat dari teks koordinat atau link Google Maps yang ditempel dari WA. */
export function parseLocation(text: string): LatLng | null {
  const t = decodeURIComponent(text.trim());
  const patterns = [
    /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,
    /@(-?\d+\.\d+),\s*(-?\d+\.\d+)/,
    /[?&](?:q|ll|query|destination|center)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/,
    /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/,
  ];
  for (const re of patterns) {
    const m = t.match(re);
    if (m) {
      const lat = parseFloat(m[1]);
      const lng = parseFloat(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  return null;
}
