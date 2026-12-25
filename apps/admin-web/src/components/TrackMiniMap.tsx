'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

interface Props {
  lat: number;
  lng: number;
  courierName?: string | null;
}

export function TrackMiniMap({ lat, lng, courierName }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [lat, lng],
      zoom: 15,
      zoomControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const icon = L.divIcon({
      className: 'gastech-track-pin',
      html: `<div style="display:flex;align-items:center;gap:4px;background:#d32f2f;color:#fff;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;box-shadow:0 2px 8px rgba(0,0,0,0.35);white-space:nowrap;border:2px solid #fff;">
        <span>🛵</span><span>${courierName || 'Kurir GasTech'}</span>
      </div>`,
      iconSize: [120, 28],
      iconAnchor: [60, 14],
    });

    markerRef.current = L.marker([lat, lng], { icon }).addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapRef.current || !markerRef.current) return;
    markerRef.current.setLatLng([lat, lng]);
    mapRef.current.panTo([lat, lng], { animate: true });
  }, [lat, lng]);

  return <div ref={containerRef} className="h-56 w-full rounded-xl border border-zinc-200" />;
}
