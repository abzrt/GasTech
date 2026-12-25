import type * as maplibregl from 'maplibre-gl';
import type { StyleSpecification } from 'maplibre-gl';

export type MapLibreMode = '3D Gelap' | '3D Terang' | 'Satelit' | 'Hybrid';

export const MAPLIBRE_MODES: MapLibreMode[] = ['3D Gelap', '3D Terang', 'Satelit', 'Hybrid'];

const SATELLITE_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    esriSat: {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      attribution: '&copy; Esri',
    },
  },
  layers: [{ id: 'esri-sat', type: 'raster', source: 'esriSat', minzoom: 0, maxzoom: 19 }],
};

const HYBRID_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    esriSat: {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      attribution: '&copy; Esri',
    },
    esriRoads: {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
    },
    esriLabels: {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
    },
  },
  layers: [
    { id: 'esri-sat', type: 'raster', source: 'esriSat', minzoom: 0, maxzoom: 19 },
    {
      id: 'esri-roads',
      type: 'raster',
      source: 'esriRoads',
      minzoom: 0,
      maxzoom: 19,
      paint: { 'raster-opacity': 0.9 },
    },
    { id: 'esri-labels', type: 'raster', source: 'esriLabels', minzoom: 0, maxzoom: 19 },
  ],
};

const DARK_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    esriDarkBase: {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 16,
      attribution: '&copy; Esri',
    },
    esriDarkRoads: {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 16,
    },
    esriDarkLabels: {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 16,
    },
  },
  layers: [
    { id: 'esri-dark-base', type: 'raster', source: 'esriDarkBase' },
    {
      id: 'esri-dark-roads',
      type: 'raster',
      source: 'esriDarkRoads',
      paint: { 'raster-opacity': 0.85 },
    },
    { id: 'esri-dark-labels', type: 'raster', source: 'esriDarkLabels' },
  ],
};

const LIGHT_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osmLight: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '&copy; OpenStreetMap',
    },
  },
  layers: [{ id: 'osm-light', type: 'raster', source: 'osmLight' }],
};

export function getMapLibreStyle(mode: MapLibreMode): string | StyleSpecification {
  switch (mode) {
    case '3D Terang':
      return LIGHT_STYLE;
    case 'Satelit':
      return SATELLITE_STYLE;
    case 'Hybrid':
      return HYBRID_STYLE;
    case '3D Gelap':
    default:
      return LIGHT_STYLE;
  }
}

/** Tambahkan layer gedung 3D jika style memiliki source vector OpenFreeMap, serta sumber garis rute menyala. */
export function ensureGlowingRouteLayers(
  map: maplibregl.Map,
  sourceId: string,
  features: GeoJSON.Feature<GeoJSON.LineString>[],
): void {
  const data: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
    type: 'FeatureCollection',
    features,
  };

  const existing = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
  if (existing) {
    existing.setData(data);
    return;
  }

  map.addSource(sourceId, { type: 'geojson', data });

  map.addLayer({
    id: `${sourceId}-glow-outer`,
    type: 'line',
    source: sourceId,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#f97316',
      'line-width': 16,
      'line-blur': 10,
      'line-opacity': 0.45,
    },
  });

  map.addLayer({
    id: `${sourceId}-glow-mid`,
    type: 'line',
    source: sourceId,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#fb923c',
      'line-width': 7,
      'line-blur': 3,
      'line-opacity': 0.78,
    },
  });

  map.addLayer({
    id: `${sourceId}-core`,
    type: 'line',
    source: sourceId,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#fde047',
      'line-width': 3.2,
      'line-opacity': 1,
    },
  });
}

/** Buat elemen DOM pin teardrop modern + pulse ring + label mengambang gelap untuk MapLibre Marker. */
export function createMapLibrePinElement(opts: {
  color: '#22c55e' | '#ef4444';
  label: string;
}): HTMLDivElement {
  const el = document.createElement('div');
  const safeLabel = opts.label.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  el.style.pointerEvents = 'auto';
  el.innerHTML = `
    <div style="position:relative;display:flex;align-items:center;transform:translate(calc(50% - 15px), -14px);">
      <div style="position:relative;width:30px;height:38px;flex-shrink:0;">
        <span class="gastech-pin-pulse" style="position:absolute;left:15px;top:32px;width:24px;height:24px;border-radius:999px;background:${opts.color};opacity:0.45;"></span>
        <span style="position:absolute;left:15px;top:32px;width:10px;height:10px;transform:translate(-50%,-50%);border-radius:999px;background:${opts.color};box-shadow:0 0 12px ${opts.color};"></span>
        <svg width="30" height="36" viewBox="0 0 30 36" fill="none" style="position:relative;z-index:2;filter:drop-shadow(0 4px 10px rgba(0,0,0,0.6));">
          <path d="M15 0C6.716 0 0 6.716 0 15c0 10.5 15 21 15 21s15-10.5 15-21C30 6.716 23.284 0 15 0z" fill="${opts.color}"/>
          <circle cx="15" cy="14" r="5.5" fill="#ffffff"/>
        </svg>
      </div>
      <div style="margin-left:6px;margin-bottom:10px;background:rgba(15,19,26,0.88);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);color:#ffffff;padding:5px 11px;border-radius:8px;font-size:11px;font-weight:700;white-space:nowrap;border:1px solid rgba(255,255,255,0.16);box-shadow:0 6px 18px rgba(0,0,0,0.48);">
        ${safeLabel}
      </div>
    </div>
  `;
  return el;
}

/** Buat elemen DOM pin Kurir GasTech (putih/merah + foto profil atau ikon motor). */
export function createCourierPinElement(opts: {
  name: string;
  badgeColor: string;
  emoji: string;
  photoUrl?: string | null;
}): HTMLDivElement {
  const el = document.createElement('div');
  el.style.cursor = 'pointer';
  const safeName = opts.name.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const hasPhoto =
    typeof opts.photoUrl === 'string' &&
    (opts.photoUrl.startsWith('http') || opts.photoUrl.startsWith('data:image/'));
  const avatarPin = hasPhoto
    ? `<img src="${opts.photoUrl}" style="width:24px;height:24px;border-radius:999px;object-fit:cover;border:2px solid ${opts.badgeColor};" />`
    : `<span style="display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:999px;background:${opts.badgeColor};color:#fff;font-size:12px;">${opts.emoji}</span>`;

  el.innerHTML = `
    <div style="display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,0.97);color:#111111;padding:3px 10px 3px 4px;border-radius:999px;font-size:11px;font-weight:800;box-shadow:0 4px 18px rgba(0,0,0,0.55);white-space:nowrap;border:2px solid ${opts.badgeColor};">
      ${avatarPin}<span>${safeName}</span>
    </div>
  `;
  return el;
}

const mlAnimFrames = new WeakMap<maplibregl.Marker, number>();

/** Animasi smooth glide marker MapLibre dari posisi lama ke posisi baru. */
export function animateMapLibreMarkerTo(
  marker: maplibregl.Marker,
  to: [number, number], // [lng, lat]
  durationMs = 1200,
): void {
  const prev = mlAnimFrames.get(marker);
  if (prev !== undefined) cancelAnimationFrame(prev);

  const start = marker.getLngLat();
  const dLng = to[0] - start.lng;
  const dLat = to[1] - start.lat;
  if (Math.abs(dLng) < 1e-7 && Math.abs(dLat) < 1e-7) return;

  const startTime = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - startTime) / durationMs);
    const ease = 1 - Math.pow(1 - t, 3);
    marker.setLngLat([start.lng + dLng * ease, start.lat + dLat * ease]);
    if (t < 1) {
      mlAnimFrames.set(marker, requestAnimationFrame(step));
    } else {
      mlAnimFrames.delete(marker);
    }
  };
  mlAnimFrames.set(marker, requestAnimationFrame(step));
}
