const routeCache = new Map<string, [number, number][]>();

/** Ambil jalur jalan raya asli via OSRM gratis (dengan cache + fallback garis lurus). */
export async function fetchRoadRoute(
  from: [number, number],
  to: [number, number],
): Promise<[number, number][]> {
  const key = `${from[0].toFixed(4)},${from[1].toFixed(4)}->${to[0].toFixed(4)},${to[1].toFixed(4)}`;
  const cached = routeCache.get(key);
  if (cached) return cached;

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from[1]},${from[0]};${to[1]},${to[0]}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('OSRM unavailable');
    const json = (await res.json()) as {
      routes?: Array<{ geometry?: { coordinates?: [number, number][] } }>;
    };
    const coords = json.routes?.[0]?.geometry?.coordinates;
    if (coords && coords.length >= 2) {
      const latLngs: [number, number][] = coords.map(([lng, lat]) => [lat, lng]);
      routeCache.set(key, latLngs);
      return latLngs;
    }
  } catch {
    // Fallback ke garis lurus bila OSRM tidak terjangkau
  }
  return [from, to];
}
