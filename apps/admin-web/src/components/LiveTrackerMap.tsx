'use client';

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { CheckCircle2, Crosshair, Navigation } from 'lucide-react';
import {
  animateMarkerTo,
  attachBaseMapLayers,
  createGlowingPinIcon,
  drawGlowingRoute,
  fetchRoadRoute,
} from '@/lib/mapLayers';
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

const NUNUKAN_CENTER: [number, number] = [4.138, 117.668];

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
  const mapRef = useRef<L.Map | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const trailLayerRef = useRef<L.LayerGroup | null>(null);
  const orderPinLayerRef = useRef<L.LayerGroup | null>(null);
  const courierLayerRef = useRef<L.LayerGroup | null>(null);
  const placeLayerRef = useRef<L.LayerGroup | null>(null);
  const courierMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const courierTrailsRef = useRef<Map<string, [number, number][]>>(new Map());
  const onClickRef = useRef(onMapClick);
  const pickModeRef = useRef(pickMode);

  const [followCourierId, setFollowCourierId] = useState<string | null>(null);

  onClickRef.current = onMapClick;
  pickModeRef.current = pickMode;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: NUNUKAN_CENTER,
      zoom: 13,
      zoomControl: false,
    });
    attachBaseMapLayers(map, 'Gelap');
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    routeLayerRef.current = L.layerGroup().addTo(map);
    trailLayerRef.current = L.layerGroup().addTo(map);
    orderPinLayerRef.current = L.layerGroup().addTo(map);
    placeLayerRef.current = L.layerGroup().addTo(map);
    courierLayerRef.current = L.layerGroup().addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => {
      if (pickModeRef.current && onClickRef.current) {
        onClickRef.current(
          Number(e.latlng.lat.toFixed(6)),
          Number(e.latlng.lng.toFixed(6)),
        );
      }
    });
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      routeLayerRef.current = null;
      trailLayerRef.current = null;
      orderPinLayerRef.current = null;
      courierLayerRef.current = null;
      placeLayerRef.current = null;
      courierMarkersRef.current.clear();
      courierTrailsRef.current.clear();
    };
  }, []);

  // Render pin order aktif & rute jalan raya menyala oranye-emas
  useEffect(() => {
    const orderLayer = orderPinLayerRef.current;
    const routeLayer = routeLayerRef.current;
    if (!orderLayer || !routeLayer) return;
    orderLayer.clearLayers();
    routeLayer.clearLayers();

    let cancelled = false;
    const courierById = new Map<string, TrackerCourier>();
    for (const c of couriers) courierById.set(c.id, c);

    for (const o of activeOrders) {
      if (
        typeof o.pickupLat === 'number' &&
        typeof o.dropoffLat === 'number' &&
        (o.pickupLat !== 0 || o.pickupLng !== 0)
      ) {
        const pickupShort = (o.pickupAddress || `Jemput ${o.code}`).slice(0, 22);
        const dropoffShort = (o.dropoffAddress || `Tujuan ${o.code}`).slice(0, 22);

        L.marker([o.pickupLat, o.pickupLng], {
          icon: createGlowingPinIcon({ color: '#22c55e', label: pickupShort }),
          zIndexOffset: 300,
        })
          .bindPopup(`<b>Jemput (${o.code})</b><br/>${o.pickupAddress}`)
          .addTo(orderLayer);

        L.marker([o.dropoffLat, o.dropoffLng], {
          icon: createGlowingPinIcon({ color: '#ef4444', label: dropoffShort }),
          zIndexOffset: 300,
        })
          .bindPopup(`<b>Tujuan (${o.code})</b><br/>${o.dropoffAddress}`)
          .addTo(orderLayer);

        // Rute utama jemput -> tujuan
        void fetchRoadRoute([o.pickupLat, o.pickupLng], [o.dropoffLat, o.dropoffLng]).then(
          (pts) => {
            if (!cancelled && routeLayerRef.current) {
              drawGlowingRoute(routeLayerRef.current, pts);
            }
          },
        );

        // Jika kurir sedang menuju jemput, gambar juga rute jalan dari posisi kurir ke jemput
        if (o.courierId && o.status === 'ACCEPTED') {
          const assigned = courierById.get(o.courierId);
          if (
            assigned &&
            typeof assigned.lastLat === 'number' &&
            typeof assigned.lastLng === 'number'
          ) {
            void fetchRoadRoute([assigned.lastLat, assigned.lastLng], [o.pickupLat, o.pickupLng]).then(
              (pts) => {
                if (!cancelled && routeLayerRef.current) {
                  drawGlowingRoute(routeLayerRef.current, pts);
                }
              },
            );
          }
        }
      }
    }

    return () => {
      cancelled = true;
    };
  }, [activeOrders, couriers]);

  // Render & animasikan pergerakan kurir secara halus (smooth glide) + jejak menyala realtime
  useEffect(() => {
    const layer = courierLayerRef.current;
    const trailLayer = trailLayerRef.current;
    if (!layer || !trailLayer) return;

    const orderByCourier = new Map<string, OrderDoc>();
    for (const o of activeOrders) {
      if (o.courierId) orderByCourier.set(o.courierId, o);
    }

    const activeIds = new Set<string>();
    trailLayer.clearLayers();

    for (const c of couriers) {
      if (typeof c.lastLat !== 'number' || typeof c.lastLng !== 'number') continue;
      activeIds.add(c.id);

      const activeOrder = orderByCourier.get(c.id);
      const badgeColor = activeOrder ? '#d32f2f' : c.isOnline ? '#16a34a' : '#71717a';
      const emoji = c.vehicleType === 'CAR' ? '🚗' : '🛵';
      const hasPhoto =
        typeof c.photoUrl === 'string' &&
        (c.photoUrl.startsWith('http') || c.photoUrl.startsWith('data:image/'));
      const avatarPin = hasPhoto
        ? `<img src="${c.photoUrl}" style="width:24px;height:24px;border-radius:999px;object-fit:cover;border:2px solid ${badgeColor};" />`
        : `<span style="display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:999px;background:${badgeColor};color:#fff;font-size:12px;">${emoji}</span>`;

      const icon = L.divIcon({
        className: 'gastech-courier-pin',
        html: `<div style="display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,0.96);color:#111111;padding:3px 10px 3px 4px;border-radius:999px;font-size:11px;font-weight:800;box-shadow:0 4px 16px rgba(0,0,0,0.48);white-space:nowrap;border:2px solid ${badgeColor};">
          ${avatarPin}<span>${c.name}</span>
        </div>`,
        iconSize: [130, 32],
        iconAnchor: [65, 16],
      });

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

      // Simpan jejak pergerakan kurir online (trail menyala)
      const prevTrail = courierTrailsRef.current.get(c.id) ?? [];
      const lastPt = prevTrail[prevTrail.length - 1];
      if (
        !lastPt ||
        Math.abs(lastPt[0] - c.lastLat) > 0.00003 ||
        Math.abs(lastPt[1] - c.lastLng) > 0.00003
      ) {
        const nextTrail = [...prevTrail, [c.lastLat, c.lastLng] as [number, number]].slice(-40);
        courierTrailsRef.current.set(c.id, nextTrail);
      }
      const currentTrail = courierTrailsRef.current.get(c.id) ?? [];
      if (c.isOnline && currentTrail.length >= 2) {
        drawGlowingRoute(trailLayer, currentTrail);
      }

      const existing = courierMarkersRef.current.get(c.id);
      if (existing) {
        existing.setIcon(icon);
        existing.setPopupContent(popupHtml);
        animateMarkerTo(existing, [c.lastLat, c.lastLng], 1200);
      } else {
        const marker = L.marker([c.lastLat, c.lastLng], { icon, zIndexOffset: 600 })
          .bindPopup(popupHtml)
          .on('click', () => setFollowCourierId(c.id))
          .addTo(layer);
        courierMarkersRef.current.set(c.id, marker);
      }

      if (followCourierId === c.id && mapRef.current) {
        mapRef.current.panTo([c.lastLat, c.lastLng], { animate: true, duration: 0.9 });
      }
    }

    // Bersihkan marker kurir yang sudah tidak ada
    for (const [id, marker] of courierMarkersRef.current.entries()) {
      if (!activeIds.has(id)) {
        layer.removeLayer(marker);
        courierMarkersRef.current.delete(id);
        courierTrailsRef.current.delete(id);
      }
    }
  }, [couriers, activeOrders, followCourierId]);

  // Render daftar tempat / toko / tempat makan (POI)
  useEffect(() => {
    const layer = placeLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!showPlaces) return;

    for (const p of places) {
      const meta = PLACE_CATEGORY_META[p.category] ?? PLACE_CATEGORY_META.OTHER;
      const icon = L.divIcon({
        className: 'gastech-poi-pin',
        html: `<div style="display:inline-flex;align-items:center;gap:3px;background:rgba(18,22,28,0.86);color:#f4f4f5;padding:3px 7px;border-radius:8px;font-size:10px;font-weight:600;border:1px solid ${meta.color};box-shadow:0 2px 8px rgba(0,0,0,0.4);white-space:nowrap;">
          <span>${meta.emoji}</span><span>${p.name}</span>
        </div>`,
        iconSize: [110, 22],
        iconAnchor: [55, 11],
      });

      const popupHtml = `
        <div style="font-size:12px;line-height:1.4">
          <div style="font-weight:700;color:#fff">${meta.emoji} ${p.name}</div>
          <div style="color:#a1a1aa">${meta.label}${p.source === 'custom' ? ' • Custom GasTech' : ' • OpenStreetMap'}</div>
          ${p.address ? `<div style="color:#e4e4e7">${p.address}</div>` : ''}
          <div style="font-family:monospace;font-size:11px;margin-top:2px;color:#a1a1aa">${p.lat}, ${p.lng}</div>
          <div style="margin-top:4px">
            <a href="https://maps.google.com/?q=${p.lat},${p.lng}" target="_blank" style="color:#f87171;font-weight:600">Buka di Google Maps ↗</a>
          </div>
        </div>
      `;

      L.marker([p.lat, p.lng], { icon }).bindPopup(popupHtml).addTo(layer);
    }
  }, [places, showPlaces]);

  useEffect(() => {
    if (!focusPoint || !mapRef.current) return;
    setFollowCourierId(null);
    mapRef.current.flyTo([focusPoint.lat, focusPoint.lng], focusPoint.zoom ?? 15, {
      duration: 0.7,
    });
  }, [focusPoint]);

  function handleRecenter() {
    if (!mapRef.current) return;
    const firstGps = couriers.find(
      (c) => c.isOnline && typeof c.lastLat === 'number' && typeof c.lastLng === 'number',
    );
    if (firstGps) {
      setFollowCourierId(firstGps.id);
      mapRef.current.flyTo([firstGps.lastLat!, firstGps.lastLng!], 15, { duration: 0.7 });
    } else {
      setFollowCourierId(null);
      mapRef.current.flyTo(NUNUKAN_CENTER, 13, { duration: 0.7 });
    }
  }

  const onlineCount = couriers.filter((c) => c.isOnline).length;
  const arrivedOrder = activeOrders.find((o) => o.status === 'ARRIVED');
  const primaryOrder = activeOrders[0];
  const followedCourier = followCourierId
    ? couriers.find((c) => c.id === followCourierId)
    : null;

  return (
    <div className="gastech-dark-map relative overflow-hidden rounded-2xl border border-zinc-800 bg-[#0d1117] shadow-xl">
      <div
        ref={containerRef}
        className={`h-[560px] w-full ${pickMode ? 'cursor-crosshair ring-2 ring-[#d32f2f]' : ''}`}
      />

      {/* HUD Kiri Atas — Status Pengiriman Realtime */}
      <div className="absolute left-3 top-3 z-[400] flex flex-col gap-2">
        <div className="pointer-events-none max-w-[260px] rounded-xl border border-white/15 bg-zinc-950/75 px-3.5 py-2.5 text-white shadow-lg backdrop-blur-md">
          <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-400">
            Status Live Tracker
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
            className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/20 px-3 py-1 text-[11px] font-bold text-amber-200 shadow backdrop-blur-md hover:bg-amber-500/30"
          >
            <Navigation className="h-3 w-3" />
            Mengikuti {followedCourier.name} • Klik untuk berhenti
          </button>
        )}
      </div>

      {/* Tombol Fokus Ulang & Ikuti Kurir di Kanan Bawah (di atas Zoom) */}
      <button
        type="button"
        onClick={handleRecenter}
        title="Ikuti Kurir Online"
        className={`absolute bottom-[92px] right-[10px] z-[400] flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border shadow-lg backdrop-blur-md transition ${
          followCourierId
            ? 'border-amber-400 bg-amber-500/30 text-amber-200'
            : 'border-white/15 bg-zinc-950/85 text-white hover:bg-zinc-800'
        }`}
      >
        <Crosshair className="h-4 w-4" />
      </button>

      {/* Kartu Glassmorphism Bawah bila ada kurir sudah sampai tujuan */}
      {arrivedOrder && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 z-[400] w-[92%] max-w-md -translate-x-1/2 rounded-2xl border border-white/15 bg-zinc-950/80 px-4 py-3.5 text-white shadow-2xl backdrop-blur-md">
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
