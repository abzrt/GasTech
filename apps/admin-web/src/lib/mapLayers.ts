import L from 'leaflet';

export type BaseMapMode = 'Gelap' | 'Standar' | 'Satelit' | 'Hybrid' | 'Terrain';

/** Pasang layer peta dasar (Gelap, Standar, Satelit, Hybrid, Terrain) + tombol switcher di pojok kanan atas. */
export function attachBaseMapLayers(map: L.Map, defaultMode: BaseMapMode = 'Gelap'): void {
  const gelap = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap',
    maxZoom: 19,
    className: 'gastech-dark-tiles',
  });

  const standar = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap',
    maxZoom: 19,
  });

  const satelit = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    {
      attribution: '&copy; Esri',
      maxZoom: 19,
    },
  );

  const hybrid = L.layerGroup([
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { attribution: '&copy; Esri', maxZoom: 19 },
    ),
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19, opacity: 0.9 },
    ),
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19 },
    ),
  ]);

  const terrain = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenTopoMap',
    maxZoom: 17,
  });

  const layers: Record<BaseMapMode, L.Layer> = {
    Gelap: gelap,
    Standar: standar,
    Satelit: satelit,
    Hybrid: hybrid,
    Terrain: terrain,
  };

  (layers[defaultMode] ?? gelap).addTo(map);

  L.control.layers(layers, undefined, { position: 'topright' }).addTo(map);
}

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

/** Gambar garis rute menyala oranye-emas berlapis (glow effect). */
export function drawGlowingRoute(layer: L.LayerGroup, points: [number, number][]): void {
  if (points.length < 2) return;
  L.polyline(points, {
    color: '#f97316',
    weight: 14,
    opacity: 0.18,
    lineCap: 'round',
    lineJoin: 'round',
  }).addTo(layer);
  L.polyline(points, {
    color: '#fb923c',
    weight: 7,
    opacity: 0.45,
    lineCap: 'round',
    lineJoin: 'round',
  }).addTo(layer);
  L.polyline(points, {
    color: '#fde047',
    weight: 3.2,
    opacity: 0.98,
    lineCap: 'round',
    lineJoin: 'round',
  }).addTo(layer);
}

const markerAnimFrames = new WeakMap<L.Marker, number>();

/** Animasi perpindahan marker kurir secara halus (smooth glide) tanpa lompat. */
export function animateMarkerTo(
  marker: L.Marker,
  to: [number, number],
  durationMs = 1200,
): void {
  const prevFrame = markerAnimFrames.get(marker);
  if (prevFrame !== undefined) cancelAnimationFrame(prevFrame);

  const start = marker.getLatLng();
  const dLat = to[0] - start.lat;
  const dLng = to[1] - start.lng;
  if (Math.abs(dLat) < 1e-7 && Math.abs(dLng) < 1e-7) return;

  const startTime = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - startTime) / durationMs);
    // Ease-out cubic
    const ease = 1 - Math.pow(1 - t, 3);
    marker.setLatLng([start.lat + dLat * ease, start.lng + dLng * ease]);
    if (t < 1) {
      markerAnimFrames.set(marker, requestAnimationFrame(step));
    } else {
      markerAnimFrames.delete(marker);
    }
  };
  markerAnimFrames.set(marker, requestAnimationFrame(step));
}

/** Pin modern bergaya teardrop dengan efek pulse & label mengambang gelap. */
export function createGlowingPinIcon(opts: {
  color: '#22c55e' | '#ef4444';
  label: string;
}): L.DivIcon {
  const safeLabel = opts.label.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = `
    <div style="position:relative;display:flex;align-items:center;pointer-events:auto;">
      <div style="position:relative;width:30px;height:38px;flex-shrink:0;">
        <span class="gastech-pin-pulse" style="position:absolute;left:15px;top:32px;width:24px;height:24px;border-radius:999px;background:${opts.color};opacity:0.45;"></span>
        <span style="position:absolute;left:15px;top:32px;width:10px;height:10px;transform:translate(-50%,-50%);border-radius:999px;background:${opts.color};box-shadow:0 0 12px ${opts.color};"></span>
        <svg width="30" height="36" viewBox="0 0 30 36" fill="none" style="position:relative;z-index:2;filter:drop-shadow(0 4px 10px rgba(0,0,0,0.55));">
          <path d="M15 0C6.716 0 0 6.716 0 15c0 10.5 15 21 15 21s15-10.5 15-21C30 6.716 23.284 0 15 0z" fill="${opts.color}"/>
          <circle cx="15" cy="14" r="5.5" fill="#ffffff"/>
        </svg>
      </div>
      <div style="margin-left:6px;margin-bottom:10px;background:rgba(18,22,28,0.86);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);color:#ffffff;padding:5px 11px;border-radius:8px;font-size:11px;font-weight:700;white-space:nowrap;border:1px solid rgba(255,255,255,0.14);box-shadow:0 6px 18px rgba(0,0,0,0.45);">
        ${safeLabel}
      </div>
    </div>
  `;
  return L.divIcon({
    className: 'gastech-glow-pin',
    html,
    iconSize: [160, 38],
    iconAnchor: [15, 34],
  });
}
