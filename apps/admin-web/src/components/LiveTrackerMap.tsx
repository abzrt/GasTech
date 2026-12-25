'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { OrderDoc } from '@/lib/orders';

export interface TrackerCourier {
  id: string;
  name: string;
  phone: string;
  vehicleType: 'MOTOR' | 'CAR';
  plate?: string;
  status: 'ACTIVE' | 'SUSPENDED';
  isOnline: boolean;
  lastLat?: number | null;
  lastLng?: number | null;
  lastSeenAt?: { seconds: number } | null;
}

interface Props {
  couriers: TrackerCourier[];
  activeOrders: OrderDoc[];
  focusCourierId: string | null;
}

const NUNUKAN_CENTER: [number, number] = [4.138, 117.668];

export function LiveTrackerMap({ couriers, activeOrders, focusCourierId }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: NUNUKAN_CENTER,
      zoom: 13,
      zoomControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();

    const orderByCourier = new Map<string, OrderDoc>();
    for (const o of activeOrders) {
      if (o.courierId) orderByCourier.set(o.courierId, o);
    }

    // Gambar rute & pin untuk order aktif
    for (const o of activeOrders) {
      if (typeof o.pickupLat === 'number' && typeof o.dropoffLat === 'number') {
        L.polyline(
          [
            [o.pickupLat, o.pickupLng],
            [o.dropoffLat, o.dropoffLng],
          ],
          { color: '#d32f2f', weight: 3, dashArray: '6 6', opacity: 0.75 },
        ).addTo(layer);

        L.circleMarker([o.pickupLat, o.pickupLng], {
          radius: 6,
          color: '#111111',
          fillColor: '#ffffff',
          fillOpacity: 1,
          weight: 2,
        })
          .bindPopup(`<b>Jemput (${o.code})</b><br/>${o.pickupAddress}`)
          .addTo(layer);

        L.circleMarker([o.dropoffLat, o.dropoffLng], {
          radius: 6,
          color: '#d32f2f',
          fillColor: '#d32f2f',
          fillOpacity: 1,
          weight: 2,
        })
          .bindPopup(`<b>Tujuan (${o.code})</b><br/>${o.dropoffAddress}`)
          .addTo(layer);
      }
    }

    // Gambar marker posisi kurir realtime
    for (const c of couriers) {
      if (typeof c.lastLat !== 'number' || typeof c.lastLng !== 'number') continue;
      const activeOrder = orderByCourier.get(c.id);
      const bg = activeOrder ? '#d32f2f' : c.isOnline ? '#16a34a' : '#71717a';
      const emoji = c.vehicleType === 'CAR' ? '🚗' : '🛵';

      const icon = L.divIcon({
        className: 'gastech-courier-pin',
        html: `<div style="display:flex;align-items:center;gap:4px;background:${bg};color:#fff;padding:4px 8px;border-radius:999px;font-size:11px;font-weight:700;box-shadow:0 2px 6px rgba(0,0,0,0.35);white-space:nowrap;border:2px solid #fff;">
          <span>${emoji}</span><span>${c.name}</span>
        </div>`,
        iconSize: [110, 28],
        iconAnchor: [55, 14],
      });

      const popupHtml = `
        <div style="font-size:12px;line-height:1.4">
          <div style="font-weight:700">${c.name} (${c.plate || '-'})</div>
          <div>Status: <b>${activeOrder ? 'Sedang Antar' : c.isOnline ? 'Online' : 'Offline'}</b></div>
          ${activeOrder ? `<div>Order: <b>${activeOrder.code}</b> (${activeOrder.status})</div>` : ''}
          <div style="margin-top:4px">
            <a href="https://maps.google.com/?q=${c.lastLat},${c.lastLng}" target="_blank" style="color:#d32f2f;font-weight:600">Buka di Google Maps ↗</a>
          </div>
        </div>
      `;

      L.marker([c.lastLat, c.lastLng], { icon }).bindPopup(popupHtml).addTo(layer);
    }
  }, [couriers, activeOrders]);

  useEffect(() => {
    if (!focusCourierId || !mapRef.current) return;
    const c = couriers.find((x) => x.id === focusCourierId);
    if (c && typeof c.lastLat === 'number' && typeof c.lastLng === 'number') {
      mapRef.current.flyTo([c.lastLat, c.lastLng], 15, { duration: 0.8 });
    }
  }, [focusCourierId, couriers]);

  return <div ref={containerRef} className="h-[560px] w-full rounded-xl border border-zinc-200" />;
}
