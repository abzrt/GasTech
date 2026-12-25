'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { attachBaseMapLayers } from '@/lib/mapLayers';
import type { OrderDoc } from '@/lib/orders';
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
  const courierLayerRef = useRef<L.LayerGroup | null>(null);
  const placeLayerRef = useRef<L.LayerGroup | null>(null);
  const onClickRef = useRef(onMapClick);
  const pickModeRef = useRef(pickMode);

  onClickRef.current = onMapClick;
  pickModeRef.current = pickMode;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: NUNUKAN_CENTER,
      zoom: 13,
      zoomControl: true,
    });
    attachBaseMapLayers(map);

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
      courierLayerRef.current = null;
      placeLayerRef.current = null;
    };
  }, []);

  // Render kurir & order aktif
  useEffect(() => {
    const layer = courierLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    const orderByCourier = new Map<string, OrderDoc>();
    for (const o of activeOrders) {
      if (o.courierId) orderByCourier.set(o.courierId, o);
    }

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

    for (const c of couriers) {
      if (typeof c.lastLat !== 'number' || typeof c.lastLng !== 'number') continue;
      const activeOrder = orderByCourier.get(c.id);
      const bg = activeOrder ? '#d32f2f' : c.isOnline ? '#16a34a' : '#71717a';
      const emoji = c.vehicleType === 'CAR' ? '🚗' : '🛵';

      const hasPhoto =
        typeof c.photoUrl === 'string' &&
        (c.photoUrl.startsWith('http') || c.photoUrl.startsWith('data:image/'));
      const avatarPin = hasPhoto
        ? `<img src="${c.photoUrl}" style="width:20px;height:20px;border-radius:999px;object-fit:cover;border:1px solid #fff;" />`
        : `<span>${emoji}</span>`;

      const icon = L.divIcon({
        className: 'gastech-courier-pin',
        html: `<div style="display:flex;align-items:center;gap:5px;background:${bg};color:#fff;padding:3px 8px 3px 4px;border-radius:999px;font-size:11px;font-weight:700;box-shadow:0 2px 6px rgba(0,0,0,0.35);white-space:nowrap;border:2px solid #fff;">
          ${avatarPin}<span>${c.name}</span>
        </div>`,
        iconSize: [120, 30],
        iconAnchor: [60, 15],
      });

      const popupHtml = `
        <div style="font-size:12px;line-height:1.4">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
            ${hasPhoto ? `<img src="${c.photoUrl}" style="width:34px;height:34px;border-radius:999px;object-fit:cover;border:1px solid #e4e4e7;" />` : ''}
            <div>
              <div style="font-weight:700">${c.name} (${c.plate || '-'})</div>
              <div>Status: <b>${activeOrder ? 'Sedang Antar' : c.isOnline ? 'Online' : 'Offline'}</b></div>
            </div>
          </div>
          ${activeOrder ? `<div>Order: <b>${activeOrder.code}</b> (${activeOrder.status})</div>` : ''}
          <div style="margin-top:4px">
            <a href="https://maps.google.com/?q=${c.lastLat},${c.lastLng}" target="_blank" style="color:#d32f2f;font-weight:600">Buka di Google Maps ↗</a>
          </div>
        </div>
      `;

      L.marker([c.lastLat, c.lastLng], { icon, zIndexOffset: 500 }).bindPopup(popupHtml).addTo(layer);
    }
  }, [couriers, activeOrders]);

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
        html: `<div style="display:inline-flex;align-items:center;gap:3px;background:#ffffff;color:#111111;padding:2px 6px;border-radius:8px;font-size:10px;font-weight:600;border:1.5px solid ${meta.color};box-shadow:0 1px 4px rgba(0,0,0,0.22);white-space:nowrap;">
          <span>${meta.emoji}</span><span>${p.name}</span>
        </div>`,
        iconSize: [100, 22],
        iconAnchor: [50, 11],
      });

      const popupHtml = `
        <div style="font-size:12px;line-height:1.4">
          <div style="font-weight:700">${meta.emoji} ${p.name}</div>
          <div style="color:#52525b">${meta.label}${p.source === 'custom' ? ' • Custom GasTech' : ' • OpenStreetMap'}</div>
          ${p.address ? `<div>${p.address}</div>` : ''}
          <div style="font-family:monospace;font-size:11px;margin-top:2px">${p.lat}, ${p.lng}</div>
          <div style="margin-top:4px">
            <a href="https://maps.google.com/?q=${p.lat},${p.lng}" target="_blank" style="color:#d32f2f;font-weight:600">Buka di Google Maps ↗</a>
          </div>
        </div>
      `;

      L.marker([p.lat, p.lng], { icon }).bindPopup(popupHtml).addTo(layer);
    }
  }, [places, showPlaces]);

  useEffect(() => {
    if (!focusPoint || !mapRef.current) return;
    mapRef.current.flyTo([focusPoint.lat, focusPoint.lng], focusPoint.zoom ?? 15, {
      duration: 0.7,
    });
  }, [focusPoint]);

  return (
    <div
      ref={containerRef}
      className={`h-[560px] w-full rounded-xl border border-zinc-200 ${
        pickMode ? 'cursor-crosshair ring-2 ring-[#d32f2f]' : ''
      }`}
    />
  );
}
