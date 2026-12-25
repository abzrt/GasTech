'use client';

import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Bike, CheckCircle2, Crosshair, Layers, Minus, Plus } from 'lucide-react';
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
import type { OrderStatus } from '@/lib/orders';

interface Props {
  lat: number;
  lng: number;
  courierName?: string | null;
  courierPlate?: string | null;
  courierPhotoUrl?: string | null;
  status?: OrderStatus;
  pickupLat?: number | null;
  pickupLng?: number | null;
  dropoffLat?: number | null;
  dropoffLng?: number | null;
}

const CUSTOMER_STATUS_HEADLINE: Record<string, string> = {
  SEARCHING: 'Mencari Kurir Terdekat...',
  ACCEPTED: 'Kurir Menuju Titik Jemput',
  AT_PICKUP: 'Kurir Tiba di Titik Jemput',
  ON_TRIP: 'Kurir Menuju Lokasimu',
  ARRIVED: 'Kurir Sudah Sampai!',
  COMPLETED: 'Pesanan Selesai!',
  WAITING_PAYMENT: 'Menunggu Konfirmasi Pembayaran',
};

export function TrackMiniMap({
  lat,
  lng,
  courierName,
  courierPlate,
  courierPhotoUrl,
  status = 'ON_TRIP',
  pickupLat,
  pickupLng,
  dropoffLat,
  dropoffLng,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const extraMarkersRef = useRef<maplibregl.Marker[]>([]);
  const trailPointsRef = useRef<[number, number][]>([]);
  const routeFeaturesRef = useRef<GeoJSON.Feature<GeoJSON.LineString>[]>([]);
  const trailFeaturesRef = useRef<GeoJSON.Feature<GeoJSON.LineString>[]>([]);

  const [mode, setMode] = useState<MapLibreMode>('3D Gelap');
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);

  const hasPhoto =
    typeof courierPhotoUrl === 'string' &&
    (courierPhotoUrl.startsWith('http') || courierPhotoUrl.startsWith('data:image/'));

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: getMapLibreStyle('3D Gelap'),
      center: [lng, lat],
      zoom: 15.5,
      pitch: 50,
      bearing: -12,
      attributionControl: { compact: true },
    });

    trailPointsRef.current = [[lng, lat]];

    map.on('style.load', () => {
      ensureGlowingRouteLayers(map, 'track-order-route', routeFeaturesRef.current);
      ensureGlowingRouteLayers(map, 'track-courier-trail', trailFeaturesRef.current);
    });

    const el = createCourierPinElement({
      name: courierName || 'Kurir GasTech',
      badgeColor: '#d32f2f',
      emoji: '🛵',
      photoUrl: courierPhotoUrl,
    });
    markerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
      .setLngLat([lng, lat])
      .addTo(map);
    mapRef.current = map;

    return () => {
      markerRef.current?.remove();
      markerRef.current = null;
      extraMarkersRef.current.forEach((m) => m.remove());
      extraMarkersRef.current = [];
      trailPointsRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !markerRef.current) return;
    animateMapLibreMarkerTo(markerRef.current, [lng, lat], 1200);
    map.easeTo({ center: [lng, lat], duration: 900 });

    const prev = trailPointsRef.current;
    const last = prev[prev.length - 1];
    if (!last || Math.abs(last[0] - lng) > 0.00003 || Math.abs(last[1] - lat) > 0.00003) {
      trailPointsRef.current = [...prev, [lng, lat] as [number, number]].slice(-50);
    }
    if (trailPointsRef.current.length >= 2) {
      trailFeaturesRef.current = [
        {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: trailPointsRef.current },
        },
      ];
      if (map.isStyleLoaded()) {
        ensureGlowingRouteLayers(map, 'track-courier-trail', trailFeaturesRef.current);
      }
    }
  }, [lat, lng]);

  useEffect(() => {
    const map = mapRef.current;
    extraMarkersRef.current.forEach((m) => m.remove());
    extraMarkersRef.current = [];
    if (!map) return;

    let cancelled = false;
    const hasPickup = typeof pickupLat === 'number' && typeof pickupLng === 'number';
    const hasDropoff = typeof dropoffLat === 'number' && typeof dropoffLng === 'number';

    if (hasPickup) {
      extraMarkersRef.current.push(
        new maplibregl.Marker({
          element: createMapLibrePinElement({ color: '#22c55e', label: 'Titik Jemput' }),
          anchor: 'bottom',
        })
          .setLngLat([pickupLng!, pickupLat!])
          .addTo(map),
      );
    }
    if (hasDropoff) {
      extraMarkersRef.current.push(
        new maplibregl.Marker({
          element: createMapLibrePinElement({ color: '#ef4444', label: 'Lokasi Anda' }),
          anchor: 'bottom',
        })
          .setLngLat([dropoffLng!, dropoffLat!])
          .addTo(map),
      );
    }

    if (hasPickup && hasDropoff) {
      void fetchRoadRoute([pickupLat!, pickupLng!], [dropoffLat!, dropoffLng!]).then((pts) => {
        if (cancelled || !mapRef.current) return;
        routeFeaturesRef.current =
          pts.length >= 2
            ? [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: {
                    type: 'LineString',
                    coordinates: pts.map(([pLat, pLng]) => [pLng, pLat]),
                  },
                },
              ]
            : [];
        if (mapRef.current.isStyleLoaded()) {
          ensureGlowingRouteLayers(mapRef.current, 'track-order-route', routeFeaturesRef.current);
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [pickupLat, pickupLng, dropoffLat, dropoffLng]);

  function switchMode(next: MapLibreMode) {
    setMode(next);
    setLayerMenuOpen(false);
    mapRef.current?.setStyle(getMapLibreStyle(next));
  }

  const isArrivedOrDone = status === 'ARRIVED' || status === 'COMPLETED';
  const headline = CUSTOMER_STATUS_HEADLINE[status] ?? 'Kurir Dalam Perjalanan';

  return (
    <div
      className={`gastech-dark-map relative overflow-hidden rounded-2xl border border-zinc-800 bg-[#0d1117] shadow-2xl ${
        mode === '3D Gelap' ? 'gastech-invert-canvas' : ''
      }`}
    >
      <div ref={containerRef} className="h-[390px] w-full" />

      {/* HUD Kiri Atas */}
      <div className="pointer-events-none absolute left-3 top-3 z-20 max-w-[230px] rounded-xl border border-white/15 bg-zinc-950/75 px-3 py-2 text-white shadow-lg backdrop-blur-md">
        <div className="text-[10px] font-medium text-zinc-400">Status Pengiriman:</div>
        <div className="text-xs font-extrabold text-white">{headline}</div>
      </div>

      {/* Switcher Mode Peta Kanan Atas */}
      <div className="absolute right-3 top-3 z-20 flex flex-col items-end gap-1.5">
        <button
          type="button"
          onClick={() => setLayerMenuOpen((v) => !v)}
          title="Ganti Mode Peta"
          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-zinc-950/80 text-white shadow-lg backdrop-blur-md hover:bg-zinc-800"
        >
          <Layers className="h-4 w-4" />
        </button>
        {layerMenuOpen && (
          <div className="w-32 overflow-hidden rounded-xl border border-white/15 bg-zinc-950/90 p-1 text-xs text-white shadow-2xl backdrop-blur-md">
            {MAPLIBRE_MODES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => switchMode(m)}
                className={`block w-full cursor-pointer rounded-lg px-2.5 py-1.5 text-left font-semibold ${
                  mode === m ? 'bg-[#d32f2f] text-white' : 'text-zinc-200 hover:bg-white/10'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Kontrol Kanan Bawah */}
      <div className="absolute bottom-24 right-3 z-20 flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() =>
            mapRef.current?.flyTo({ center: [lng, lat], zoom: 16, pitch: 50, duration: 600 })
          }
          title="Fokus ke Kurir"
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-zinc-950/85 text-white shadow-lg backdrop-blur-md hover:bg-zinc-800"
        >
          <Crosshair className="h-4 w-4" />
        </button>
        <div className="flex flex-col overflow-hidden rounded-lg border border-white/15 bg-zinc-950/85 text-white shadow-lg backdrop-blur-md">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn({ duration: 250 })}
            className="flex h-8 w-8 cursor-pointer items-center justify-center border-b border-white/10 hover:bg-zinc-800"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut({ duration: 250 })}
            className="flex h-8 w-8 cursor-pointer items-center justify-center hover:bg-zinc-800"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Kartu Glassmorphism Bawah */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-20 rounded-2xl border border-white/15 bg-zinc-950/82 px-4 py-3 text-white shadow-2xl backdrop-blur-md">
        {isArrivedOrDone ? (
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-500 text-white shadow-lg shadow-green-500/30">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <div className="text-sm font-extrabold">
                {status === 'COMPLETED' ? 'Pesanan Selesai!' : 'Kurir Sudah Sampai!'}
              </div>
              <div className="text-[11px] leading-snug text-zinc-300">
                {status === 'COMPLETED'
                  ? 'Terima kasih telah menggunakan GasTech! Jangan lupa beri rating di bawah.'
                  : 'Silakan temui kurir Anda di luar. Terima kasih telah menggunakan GasTech!'}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            {hasPhoto ? (
              <img
                src={courierPhotoUrl!}
                alt={courierName ?? 'Kurir'}
                className="h-10 w-10 shrink-0 rounded-full border-2 border-[#d32f2f] object-cover"
              />
            ) : (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#d32f2f] text-white">
                <Bike className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold">
                {courierName || 'Kurir GasTech'}
              </div>
              <div className="truncate text-[11px] text-zinc-300">
                {courierPlate ? `${courierPlate} • ` : ''}
                {headline}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
