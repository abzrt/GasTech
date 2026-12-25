'use client';

import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  CheckCircle2,
  Compass,
  Crosshair,
  Layers,
  Minus,
  Navigation,
  Plus,
} from 'lucide-react';
import { fetchRoadRoute } from '@/lib/mapLayers';
import {
  animateMapLibreMarkerTo,
  createCourierPinElement,
  createMapLibrePinElement,
  ensureGlowingRouteLayers,
  getMapLibreStyle,
  MAPLIBRE_MODES,
  type MapLibreMode,
} from '@/lib/maplibreStyles';
import { STATUS_LABEL, type OrderDoc } from '@/lib/orders';
import { PLACE_CATEGORY_META, type MapPlace, type TrackerCourier } from '@/lib/places';

interface Props {
  couriers: TrackerCourier[];
  activeOrders: OrderDoc[];
  places: MapPlace[];
  showPlaces: boolean;
  focusPoint: { lat: number; lng: number; zoom?: number } | null;
  pickMode: boolean;
  onMapClick?: (lat: number, lng: number) => void;
}

const NUNUKAN_CENTER: [number, number] = [117.668, 4.138]; // [lng, lat]

export function LiveTrackerMap({
  couriers,
  activeOrders,
  places,
  showPlaces,
  focusPoint,
  pickMode,
  onMapClick,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const courierMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const orderMarkersRef = useRef<maplibregl.Marker[]>([]);
  const placeMarkersRef = useRef<maplibregl.Marker[]>([]);
  const courierTrailsRef = useRef<Map<string, [number, number][]>>(new Map());
  const routeFeaturesRef = useRef<GeoJSON.Feature<GeoJSON.LineString>[]>([]);
  const trailFeaturesRef = useRef<GeoJSON.Feature<GeoJSON.LineString>[]>([]);
  const onClickRef = useRef(onMapClick);
  const pickModeRef = useRef(pickMode);

  const [mode, setMode] = useState<MapLibreMode>('3D Gelap');
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);
  const [is3D, setIs3D] = useState(true);
  const [followCourierId, setFollowCourierId] = useState<string | null>(null);

  onClickRef.current = onMapClick;
  pickModeRef.current = pickMode;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: getMapLibreStyle('3D Gelap'),
      center: NUNUKAN_CENTER,
      zoom: 13.5,
      pitch: 48,
      bearing: -10,
      attributionControl: { compact: true },
    });

    map.on('style.load', () => {
      ensureGlowingRouteLayers(map, 'gastech-order-routes', routeFeaturesRef.current);
      ensureGlowingRouteLayers(map, 'gastech-courier-trails', trailFeaturesRef.current);
    });

    map.on('click', (e) => {
      if (pickModeRef.current && onClickRef.current) {
        onClickRef.current(
          Number(e.lngLat.lat.toFixed(6)),
          Number(e.lngLat.lng.toFixed(6)),
        );
      }
    });

    mapRef.current = map;

    return () => {
      courierMarkersRef.current.forEach((m) => m.remove());
      courierMarkersRef.current.clear();
      orderMarkersRef.current.forEach((m) => m.remove());
      orderMarkersRef.current = [];
      placeMarkersRef.current.forEach((m) => m.remove());
      placeMarkersRef.current = [];
      courierTrailsRef.current.clear();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Ganti style peta (3D Gelap / 3D Terang / Satelit / Hybrid)
  function switchMode(next: MapLibreMode) {
    setMode(next);
    setLayerMenuOpen(false);
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(getMapLibreStyle(next));
  }

  function toggle3D() {
    const next = !is3D;
    setIs3D(next);
    mapRef.current?.easeTo({ pitch: next ? 48 : 0, bearing: next ? -10 : 0, duration: 550 });
  }

  // Render pin order aktif & rute jalan raya menyala oranye-emas
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    orderMarkersRef.current.forEach((m) => m.remove());
    orderMarkersRef.current = [];

    let cancelled = false;
    const courierById = new Map<string, TrackerCourier>();
    for (const c of couriers) courierById.set(c.id, c);

    const routePromises: Promise<[number, number][]>[] = [];

    for (const o of activeOrders) {
      if (
        typeof o.pickupLat === 'number' &&
        typeof o.dropoffLat === 'number' &&
        (o.pickupLat !== 0 || o.pickupLng !== 0)
      ) {
        const pickupShort = (o.pickupAddress || `Jemput ${o.code}`).slice(0, 22);
        const dropoffShort = (o.dropoffAddress || `Tujuan ${o.code}`).slice(0, 22);

        const pMarker = new maplibregl.Marker({
          element: createMapLibrePinElement({ color: '#22c55e', label: pickupShort }),
          anchor: 'bottom',
        })
          .setLngLat([o.pickupLng, o.pickupLat])
          .setPopup(
            new maplibregl.Popup({ offset: 22 }).setHTML(
              `<b>Jemput (${o.code})</b><br/>${o.pickupAddress}`,
            ),
          )
          .addTo(map);
        orderMarkersRef.current.push(pMarker);

        const dMarker = new maplibregl.Marker({
          element: createMapLibrePinElement({ color: '#ef4444', label: dropoffShort }),
          anchor: 'bottom',
        })
          .setLngLat([o.dropoffLng, o.dropoffLat])
          .setPopup(
            new maplibregl.Popup({ offset: 22 }).setHTML(
              `<b>Tujuan (${o.code})</b><br/>${o.dropoffAddress}`,
            ),
          )
          .addTo(map);
        orderMarkersRef.current.push(dMarker);

        routePromises.push(fetchRoadRoute([o.pickupLat, o.pickupLng], [o.dropoffLat, o.dropoffLng]));

        if (o.courierId && o.status === 'ACCEPTED') {
          const assigned = courierById.get(o.courierId);
          if (
            assigned &&
            typeof assigned.lastLat === 'number' &&
            typeof assigned.lastLng === 'number'
          ) {
            routePromises.push(
              fetchRoadRoute([assigned.lastLat, assigned.lastLng], [o.pickupLat, o.pickupLng]),
            );
          }
        }
      }
    }

    void Promise.all(routePromises).then((allRoutes) => {
      if (cancelled || !mapRef.current) return;
      const features: GeoJSON.Feature<GeoJSON.LineString>[] = allRoutes
        .filter((pts) => pts.length >= 2)
        .map((pts) => ({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: pts.map(([lat, lng]) => [lng, lat]),
          },
        }));
      routeFeaturesRef.current = features;
      if (mapRef.current.isStyleLoaded()) {
        ensureGlowingRouteLayers(mapRef.current, 'gastech-order-routes', features);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeOrders, couriers]);

  // Render & animasikan pergerakan kurir secara halus (smooth glide) + jejak menyala realtime
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const orderByCourier = new Map<string, OrderDoc>();
    for (const o of activeOrders) {
      if (o.courierId) orderByCourier.set(o.courierId, o);
    }

    const activeIds = new Set<string>();
    const trailFeatures: GeoJSON.Feature<GeoJSON.LineString>[] = [];

    for (const c of couriers) {
      if (typeof c.lastLat !== 'number' || typeof c.lastLng !== 'number') continue;
      activeIds.add(c.id);

      const activeOrder = orderByCourier.get(c.id);
      const badgeColor = activeOrder ? '#d32f2f' : c.isOnline ? '#16a34a' : '#71717a';
      const emoji = c.vehicleType === 'CAR' ? '🚗' : '🛵';
      const hasPhoto =
        typeof c.photoUrl === 'string' &&
        (c.photoUrl.startsWith('http') || c.photoUrl.startsWith('data:image/'));

      const popupHtml = `
        <div style="font-size:12px;line-height:1.45">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
            ${hasPhoto ? `<img src="${c.photoUrl}" style="width:36px;height:36px;border-radius:999px;object-fit:cover;border:1.5px solid #d32f2f;" />` : ''}
            <div>
              <div style="font-weight:700;color:#fff">${c.name} (${c.plate || '-'})</div>
              <div style="color:#a1a1aa">Status: <b style="color:#fff">${activeOrder ? 'Sedang Antar' : c.isOnline ? 'Online' : 'Offline'}</b></div>
            </div>
          </div>
          ${activeOrder ? `<div style="color:#fde047">Order: <b>${activeOrder.code}</b> (${STATUS_LABEL[activeOrder.status] ?? activeOrder.status})</div>` : ''}
          <div style="margin-top:6px">
            <a href="https://maps.google.com/?q=${c.lastLat},${c.lastLng}" target="_blank" style="color:#f87171;font-weight:700">Buka di Google Maps ↗</a>
          </div>
        </div>
      `;

      // Jejak pergerakan kurir online (glowing trail)
      const prevTrail = courierTrailsRef.current.get(c.id) ?? [];
      const lastPt = prevTrail[prevTrail.length - 1];
      if (
        !lastPt ||
        Math.abs(lastPt[0] - c.lastLng) > 0.00003 ||
        Math.abs(lastPt[1] - c.lastLat) > 0.00003
      ) {
        const nextTrail = [...prevTrail, [c.lastLng, c.lastLat] as [number, number]].slice(-40);
        courierTrailsRef.current.set(c.id, nextTrail);
      }
      const currentTrail = courierTrailsRef.current.get(c.id) ?? [];
      if (c.isOnline && currentTrail.length >= 2) {
        trailFeatures.push({
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: currentTrail },
        });
      }

      const existing = courierMarkersRef.current.get(c.id);
      if (existing) {
        existing.getPopup()?.setHTML(popupHtml);
        animateMapLibreMarkerTo(existing, [c.lastLng, c.lastLat], 1200);
      } else {
        const el = createCourierPinElement({
          name: c.name,
          badgeColor,
          emoji,
          photoUrl: c.photoUrl,
        });
        el.addEventListener('click', () => setFollowCourierId(c.id));
        const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([c.lastLng, c.lastLat])
          .setPopup(new maplibregl.Popup({ offset: 18 }).setHTML(popupHtml))
          .addTo(map);
        courierMarkersRef.current.set(c.id, marker);
      }

      if (followCourierId === c.id) {
        map.easeTo({ center: [c.lastLng, c.lastLat], duration: 900 });
      }
    }

    trailFeaturesRef.current = trailFeatures;
    if (map.isStyleLoaded()) {
      ensureGlowingRouteLayers(map, 'gastech-courier-trails', trailFeatures);
    }

    for (const [id, marker] of courierMarkersRef.current.entries()) {
      if (!activeIds.has(id)) {
        marker.remove();
        courierMarkersRef.current.delete(id);
        courierTrailsRef.current.delete(id);
      }
    }
  }, [couriers, activeOrders, followCourierId]);

  // Render daftar tempat / toko / tempat makan (POI)
  useEffect(() => {
    const map = mapRef.current;
    placeMarkersRef.current.forEach((m) => m.remove());
    placeMarkersRef.current = [];
    if (!map || !showPlaces) return;

    for (const p of places) {
      const meta = PLACE_CATEGORY_META[p.category] ?? PLACE_CATEGORY_META.OTHER;
      const el = document.createElement('div');
      el.style.cursor = 'pointer';
      const safeName = p.name.replace(/</g, '&lt;').replace(/>/g, '&gt;');
      el.innerHTML = `<div style="display:inline-flex;align-items:center;gap:3px;background:rgba(15,19,26,0.86);color:#f4f4f5;padding:3px 7px;border-radius:8px;font-size:10px;font-weight:600;border:1px solid ${meta.color};box-shadow:0 2px 8px rgba(0,0,0,0.4);white-space:nowrap;">
        <span>${meta.emoji}</span><span>${safeName}</span>
      </div>`;

      const popupHtml = `
        <div style="font-size:12px;line-height:1.4">
          <div style="font-weight:700;color:#fff">${meta.emoji} ${safeName}</div>
          <div style="color:#a1a1aa">${meta.label}${p.source === 'custom' ? ' • Custom GasTech' : ' • OpenStreetMap'}</div>
          ${p.address ? `<div style="color:#e4e4e7">${p.address}</div>` : ''}
          <div style="font-family:monospace;font-size:11px;margin-top:2px;color:#a1a1aa">${p.lat}, ${p.lng}</div>
          <div style="margin-top:4px">
            <a href="https://maps.google.com/?q=${p.lat},${p.lng}" target="_blank" style="color:#f87171;font-weight:600">Buka di Google Maps ↗</a>
          </div>
        </div>
      `;

      const m = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([p.lng, p.lat])
        .setPopup(new maplibregl.Popup({ offset: 14 }).setHTML(popupHtml))
        .addTo(map);
      placeMarkersRef.current.push(m);
    }
  }, [places, showPlaces]);

  useEffect(() => {
    if (!focusPoint || !mapRef.current) return;
    setFollowCourierId(null);
    mapRef.current.flyTo({
      center: [focusPoint.lng, focusPoint.lat],
      zoom: focusPoint.zoom ?? 15.5,
      pitch: is3D ? 48 : 0,
      duration: 850,
    });
  }, [focusPoint, is3D]);

  function handleRecenter() {
    if (!mapRef.current) return;
    const firstGps = couriers.find(
      (c) => c.isOnline && typeof c.lastLat === 'number' && typeof c.lastLng === 'number',
    );
    if (firstGps) {
      setFollowCourierId(firstGps.id);
      mapRef.current.flyTo({
        center: [firstGps.lastLng!, firstGps.lastLat!],
        zoom: 15.5,
        pitch: is3D ? 48 : 0,
        duration: 800,
      });
    } else {
      setFollowCourierId(null);
      mapRef.current.flyTo({
        center: NUNUKAN_CENTER,
        zoom: 13.5,
        pitch: is3D ? 48 : 0,
        duration: 800,
      });
    }
  }

  const onlineCount = couriers.filter((c) => c.isOnline).length;
  const arrivedOrder = activeOrders.find((o) => o.status === 'ARRIVED');
  const primaryOrder = activeOrders[0];
  const followedCourier = followCourierId
    ? couriers.find((c) => c.id === followCourierId)
    : null;

  return (
    <div
      className={`gastech-dark-map relative overflow-hidden rounded-2xl border border-zinc-800 bg-[#0d1117] shadow-xl ${
        mode === '3D Gelap' ? 'gastech-invert-canvas' : ''
      }`}
    >
      <div
        ref={containerRef}
        className={`h-[560px] w-full ${pickMode ? 'cursor-crosshair ring-2 ring-[#d32f2f]' : ''}`}
      />

      {/* HUD Kiri Atas */}
      <div className="absolute left-3 top-3 z-20 flex flex-col gap-2">
        <div className="pointer-events-none max-w-[270px] rounded-xl border border-white/15 bg-zinc-950/75 px-3.5 py-2.5 text-white shadow-lg backdrop-blur-md">
          <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-400">
            Status Live Tracker • {mode}
          </div>
          <div className="mt-0.5 text-xs font-bold text-white">
            {primaryOrder
              ? `${primaryOrder.code} • ${STATUS_LABEL[primaryOrder.status] ?? primaryOrder.status}`
              : `${onlineCount} Kurir Online • ${activeOrders.length} Order Aktif`}
          </div>
        </div>

        {followedCourier && (
          <button
            type="button"
            onClick={() => setFollowCourierId(null)}
            className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-full border border-amber-400/60 bg-zinc-950/85 px-3 py-1 text-[11px] font-bold text-amber-300 shadow-lg backdrop-blur-md hover:bg-zinc-900"
          >
            <Navigation className="h-3 w-3" />
            Mengikuti {followedCourier.name} • Klik untuk berhenti
          </button>
        )}
      </div>

      {/* Tombol Switcher Mode Peta di Kanan Atas */}
      <div className="absolute right-3 top-3 z-20 flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={() => setLayerMenuOpen((v) => !v)}
          title="Ganti Mode Peta"
          className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-zinc-950/80 text-white shadow-lg backdrop-blur-md hover:bg-zinc-800"
        >
          <Layers className="h-5 w-5" />
        </button>

        {layerMenuOpen && (
          <div className="w-36 overflow-hidden rounded-xl border border-white/15 bg-zinc-950/90 p-1.5 text-xs text-white shadow-2xl backdrop-blur-md">
            {MAPLIBRE_MODES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => switchMode(m)}
                className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left font-semibold transition ${
                  mode === m ? 'bg-[#d32f2f] text-white' : 'text-zinc-200 hover:bg-white/10'
                }`}
              >
                <span>{m}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Kontrol Sisi Kanan Bawah (3D Toggle, Ikuti Kurir, Zoom +/-) */}
      <div className="absolute bottom-4 right-3 z-20 flex flex-col gap-2">
        <button
          type="button"
          onClick={toggle3D}
          title={is3D ? 'Pindah ke Mode 2D Datar' : 'Aktifkan Mode 3D Miring'}
          className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border text-[11px] font-extrabold shadow-lg backdrop-blur-md transition ${
            is3D
              ? 'border-[#d32f2f] bg-[#d32f2f]/85 text-white'
              : 'border-white/15 bg-zinc-950/85 text-zinc-200 hover:bg-zinc-800'
          }`}
        >
          {is3D ? '3D' : '2D'}
        </button>

        <button
          type="button"
          onClick={() => mapRef.current?.resetNorthPitch({ duration: 500 })}
          title="Reset Arah Utara"
          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-zinc-950/85 text-white shadow-lg backdrop-blur-md hover:bg-zinc-800"
        >
          <Compass className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={handleRecenter}
          title="Ikuti Kurir Online"
          className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border shadow-lg backdrop-blur-md transition ${
            followCourierId
              ? 'border-amber-400 bg-amber-500/30 text-amber-200'
              : 'border-white/15 bg-zinc-950/85 text-white hover:bg-zinc-800'
          }`}
        >
          <Crosshair className="h-4 w-4" />
        </button>

        <div className="flex flex-col overflow-hidden rounded-xl border border-white/15 bg-zinc-950/85 text-white shadow-lg backdrop-blur-md">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn({ duration: 250 })}
            className="flex h-9 w-9 cursor-pointer items-center justify-center border-b border-white/10 hover:bg-zinc-800"
            title="Perbesar"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut({ duration: 250 })}
            className="flex h-9 w-9 cursor-pointer items-center justify-center hover:bg-zinc-800"
            title="Perkecil"
          >
            <Minus className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Kartu Glassmorphism Bawah bila ada kurir sudah sampai tujuan */}
      {arrivedOrder && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 z-20 w-[86%] max-w-md -translate-x-1/2 rounded-2xl border border-white/15 bg-zinc-950/80 px-4 py-3.5 text-white shadow-2xl backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-500 text-white shadow-md shadow-green-500/30">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <div className="text-sm font-extrabold">Kurir Sudah Sampai!</div>
              <div className="text-xs text-zinc-300">
                {arrivedOrder.courierName || 'Kurir GasTech'} tiba di tujuan ({arrivedOrder.code}).
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
