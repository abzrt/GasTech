'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { LatLng } from '@/lib/geo';

interface Props {
  areaPolygon: LatLng[];
  draftPoints: LatLng[];
  onAddPoint: (pt: LatLng) => void;
}

export function ZoneEditorMap({ areaPolygon, draftPoints, onAddPoint }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const onAddRef = useRef(onAddPoint);
  onAddRef.current = onAddPoint;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [4.135, 117.668],
      zoom: 13,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => {
      onAddRef.current({
        lat: Number(e.latlng.lat.toFixed(6)),
        lng: Number(e.latlng.lng.toFixed(6)),
      });
    });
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

    if (areaPolygon.length >= 3) {
      L.polygon(
        areaPolygon.map((p) => [p.lat, p.lng] as [number, number]),
        { color: '#111111', weight: 2, fillOpacity: 0.05, dashArray: '4 4' },
      ).addTo(layer);
    }

    if (draftPoints.length >= 3) {
      L.polygon(
        draftPoints.map((p) => [p.lat, p.lng] as [number, number]),
        { color: '#d32f2f', weight: 2.5, fillColor: '#d32f2f', fillOpacity: 0.2 },
      ).addTo(layer);
    } else if (draftPoints.length === 2) {
      L.polyline(
        draftPoints.map((p) => [p.lat, p.lng] as [number, number]),
        { color: '#d32f2f', weight: 2.5 },
      ).addTo(layer);
    }

    draftPoints.forEach((p, idx) => {
      L.circleMarker([p.lat, p.lng], {
        radius: 6,
        color: '#ffffff',
        fillColor: '#d32f2f',
        fillOpacity: 1,
        weight: 2,
      })
        .bindTooltip(`Titik ${idx + 1}`, { direction: 'top' })
        .addTo(layer);
    });
  }, [areaPolygon, draftPoints]);

  return (
    <div
      ref={containerRef}
      className="h-[380px] w-full cursor-crosshair rounded-xl border border-zinc-200"
    />
  );
}
