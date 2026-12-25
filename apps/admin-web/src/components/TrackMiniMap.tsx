'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Bike, CheckCircle2, Crosshair } from 'lucide-react';
import {
  animateMarkerTo,
  attachBaseMapLayers,
  createGlowingPinIcon,
  drawGlowingRoute,
  fetchRoadRoute,
} from '@/lib/mapLayers';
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
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const trailLayerRef = useRef<L.LayerGroup | null>(null);
  const extraLayerRef = useRef<L.LayerGroup | null>(null);
  const trailPointsRef = useRef<[number, number][]>([]);

  const hasPhoto =
    typeof courierPhotoUrl === 'string' &&
    (courierPhotoUrl.startsWith('http') || courierPhotoUrl.startsWith('data:image/'));

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [lat, lng],
      zoom: 15,
      zoomControl: false,
    });
    attachBaseMapLayers(map, 'Gelap');
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    trailLayerRef.current = L.layerGroup().addTo(map);
    extraLayerRef.current = L.layerGroup().addTo(map);
    trailPointsRef.current = [[lat, lng]];

    const avatarHtml = hasPhoto
      ? `<img src="${courierPhotoUrl}" style="width:24px;height:24px;border-radius:999px;object-fit:cover;border:2px solid #d32f2f;" />`
      : `<span style="display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:999px;background:#d32f2f;color:#fff;font-size:12px;">🛵</span>`;

    const icon = L.divIcon({
      className: 'gastech-track-pin',
      html: `<div style="display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,0.97);color:#111111;padding:3px 10px 3px 4px;border-radius:999px;font-size:11px;font-weight:800;box-shadow:0 4px 16px rgba(0,0,0,0.5);white-space:nowrap;border:2px solid #d32f2f;">
        ${avatarHtml}<span>${courierName || 'Kurir GasTech'}</span>
      </div>`,
      iconSize: [140, 32],
      iconAnchor: [70, 16],
    });

    markerRef.current = L.marker([lat, lng], { icon, zIndexOffset: 600 }).addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      trailLayerRef.current = null;
      extraLayerRef.current = null;
      trailPointsRef.current = [];
    };
  }, []);

  // Animasikan perpindahan marker kurir secara halus + gambar jejak menyala
  useEffect(() => {
    if (!mapRef.current || !markerRef.current) return;
    animateMarkerTo(markerRef.current, [lat, lng], 1200);
    mapRef.current.panTo([lat, lng], { animate: true, duration: 0.9 });

    const prev = trailPointsRef.current;
    const last = prev[prev.length - 1];
    if (!last || Math.abs(last[0] - lat) > 0.00003 || Math.abs(last[1] - lng) > 0.00003) {
      trailPointsRef.current = [...prev, [lat, lng] as [number, number]].slice(-50);
    }
    if (trailLayerRef.current && trailPointsRef.current.length >= 2) {
      trailLayerRef.current.clearLayers();
      drawGlowingRoute(trailLayerRef.current, trailPointsRef.current);
    }
  }, [lat, lng]);

  useEffect(() => {
    const layer = extraLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    let cancelled = false;

    const hasPickup = typeof pickupLat === 'number' && typeof pickupLng === 'number';
    const hasDropoff = typeof dropoffLat === 'number' && typeof dropoffLng === 'number';

    if (hasPickup) {
      L.marker([pickupLat!, pickupLng!], {
        icon: createGlowingPinIcon({ color: '#22c55e', label: 'Titik Jemput' }),
        zIndexOffset: 300,
      }).addTo(layer);
    }
    if (hasDropoff) {
      L.marker([dropoffLat!, dropoffLng!], {
        icon: createGlowingPinIcon({ color: '#ef4444', label: 'Lokasi Anda' }),
        zIndexOffset: 300,
      }).addTo(layer);
    }

    if (hasPickup && hasDropoff) {
      void fetchRoadRoute([pickupLat!, pickupLng!], [dropoffLat!, dropoffLng!]).then((pts) => {
        if (!cancelled && extraLayerRef.current) {
          drawGlowingRoute(extraLayerRef.current, pts);
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [pickupLat, pickupLng, dropoffLat, dropoffLng]);

  const isArrivedOrDone = status === 'ARRIVED' || status === 'COMPLETED';
  const headline = CUSTOMER_STATUS_HEADLINE[status] ?? 'Kurir Dalam Perjalanan';

  return (
    <div className="gastech-dark-map relative overflow-hidden rounded-2xl border border-zinc-800 bg-[#0d1117] shadow-2xl">
      <div ref={containerRef} className="h-[380px] w-full" />

      {/* HUD Kiri Atas */}
      <div className="pointer-events-none absolute left-3 top-3 z-[400] max-w-[230px] rounded-xl border border-white/15 bg-zinc-950/75 px-3 py-2 text-white shadow-lg backdrop-blur-md">
        <div className="text-[10px] font-medium text-zinc-400">Status Pengiriman:</div>
        <div className="text-xs font-extrabold text-white">{headline}</div>
      </div>

      {/* Tombol Re-center */}
      <button
        type="button"
        onClick={() => mapRef.current?.flyTo([lat, lng], 16, { duration: 0.6 })}
        title="Fokus ke Kurir"
        className="absolute bottom-[92px] right-[10px] z-[400] flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-zinc-950/85 text-white shadow-lg backdrop-blur-md hover:bg-zinc-800"
      >
        <Crosshair className="h-4 w-4" />
      </button>

      {/* Kartu Glassmorphism Bawah */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-12 z-[400] rounded-2xl border border-white/15 bg-zinc-950/80 px-4 py-3 text-white shadow-2xl backdrop-blur-md">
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
