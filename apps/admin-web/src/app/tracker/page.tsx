'use client';

import dynamic from 'next/dynamic';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  Copy,
  Download,
  ExternalLink,
  Navigation,
  Plus,
  RefreshCw,
  Store,
  Trash2,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import {
  getCourierPresence,
  PLACE_CATEGORY_META,
  type MapPlace,
  type PlaceCategory,
  type TrackerCourier,
} from '@/lib/places';
import { getFirebaseAuth, getFirebaseDb } from '@/lib/firebase';
import { parseLocation } from '@/lib/geo';
import { STATUS_LABEL, type OrderDoc } from '@/lib/orders';

const LiveTrackerMap = dynamic(
  () => import('@/components/LiveTrackerMap').then((m) => m.LiveTrackerMap),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[560px] items-center justify-center rounded-xl border border-zinc-200 bg-white text-sm text-zinc-400">
        Memuat peta Kabupaten Nunukan...
      </div>
    ),
  },
);

function mapOsmCategory(tags: Record<string, string>): PlaceCategory {
  if (['restaurant', 'cafe', 'fast_food', 'food_court', 'ice_cream'].includes(tags.amenity)) {
    return 'FOOD';
  }
  if (tags.amenity === 'fuel') return 'FUEL';
  if (['hospital', 'clinic', 'pharmacy', 'doctors'].includes(tags.amenity)) return 'HEALTH';
  if (tags.shop) return 'SHOP';
  return 'OTHER';
}

export default function TrackerPage() {
  const [couriers, setCouriers] = useState<TrackerCourier[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [customPlaces, setCustomPlaces] = useState<MapPlace[]>([]);
  const [osmPlaces, setOsmPlaces] = useState<MapPlace[]>([]);

  const [panelTab, setPanelTab] = useState<'COURIERS' | 'PLACES'>('COURIERS');
  const [onlyOnline, setOnlyOnline] = useState(false);
  const [showPlaces, setShowPlaces] = useState(true);
  const [placeCat, setPlaceCat] = useState<'ALL' | PlaceCategory>('ALL');
  const [placeSearch, setPlaceSearch] = useState('');
  const [focusPoint, setFocusPoint] = useState<{ lat: number; lng: number; zoom?: number } | null>(
    null,
  );
  const [loadingOsm, setLoadingOsm] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  // Form tambah tempat custom
  const [showAddPlace, setShowAddPlace] = useState(false);
  const [placeName, setPlaceName] = useState('');
  const [placeCategory, setPlaceCategory] = useState<PlaceCategory>('FOOD');
  const [placeAddress, setPlaceAddress] = useState('');
  const [placeCoord, setPlaceCoord] = useState('');

  useEffect(() => {
    const db = getFirebaseDb();
    const u1 = onSnapshot(collection(db, 'couriers'), (snap) =>
      setCouriers(
        snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TrackerCourier, 'id'>) })),
      ),
    );
    const u2 = onSnapshot(collection(db, 'orders'), (snap) =>
      setOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrderDoc, 'id'>) }))),
    );
    const u3 = onSnapshot(collection(db, 'places'), (snap) =>
      setCustomPlaces(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name ?? ''),
            category: (data.category as PlaceCategory) ?? 'OTHER',
            lat: Number(data.lat),
            lng: Number(data.lng),
            address: data.address ?? null,
            source: 'custom',
          };
        }),
      ),
    );
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  const activeOrders = orders.filter((o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED');
  const orderByCourier = new Map<string, OrderDoc>();
  for (const o of activeOrders) {
    if (o.courierId) orderByCourier.set(o.courierId, o);
  }

  const effectiveCouriers = useMemo(
    () =>
      couriers.map((c) => {
        const p = getCourierPresence(c, nowMs);
        // Kurir dengan sinyal terputus > 5 menit dianggap offline di peta & hitungan online
        return { ...c, isOnline: c.isOnline && p.state !== 'LOST' };
      }),
    [couriers, nowMs],
  );

  const visibleCouriers = onlyOnline
    ? effectiveCouriers.filter((c) => c.isOnline)
    : effectiveCouriers;
  const onlineCount = effectiveCouriers.filter((c) => c.isOnline).length;

  async function forceSetOffline(courierId: string, name: string) {
    try {
      await updateDoc(doc(getFirebaseDb(), 'couriers', courierId), {
        isOnline: false,
        updatedAt: serverTimestamp(),
      });
      setMsg(`Status ${name} berhasil diubah menjadi OFFLINE.`);
    } catch {
      setMsg(`Gagal mengubah status ${name}.`);
    }
  }

  const allPlaces = useMemo(() => [...customPlaces, ...osmPlaces], [customPlaces, osmPlaces]);
  const filteredPlaces = useMemo(() => {
    const q = placeSearch.trim().toLowerCase();
    return allPlaces.filter((p) => {
      if (placeCat !== 'ALL' && p.category !== placeCat) return false;
      if (q && !p.name.toLowerCase().includes(q) && !(p.address ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [allPlaces, placeCat, placeSearch]);

  async function loadOsmPlaces() {
    setLoadingOsm(true);
    setMsg('');
    try {
      // Bounding box Pulau Nunukan & Sebatik
      const query = `[out:json][timeout:20];(
        node["amenity"~"restaurant|cafe|fast_food|fuel|hospital|clinic|pharmacy|marketplace|ferry_terminal"](4.00,117.55,4.18,117.95);
        node["shop"](4.00,117.55,4.18,117.95);
      );out body 120;`;
      const res = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        body: 'data=' + encodeURIComponent(query),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      if (!res.ok) throw new Error('Server peta OpenStreetMap sedang sibuk, coba lagi sebentar.');
      const json = (await res.json()) as {
        elements?: { id: number; lat?: number; lon?: number; tags?: Record<string, string> }[];
      };
      const items: MapPlace[] = [];
      for (const el of json.elements ?? []) {
        const name = el.tags?.name?.trim();
        if (!name || typeof el.lat !== 'number' || typeof el.lon !== 'number') continue;
        items.push({
          id: `osm-${el.id}`,
          name,
          category: mapOsmCategory(el.tags ?? {}),
          lat: Number(el.lat.toFixed(6)),
          lng: Number(el.lon.toFixed(6)),
          address: el.tags?.['addr:street'] ?? el.tags?.shop ?? el.tags?.amenity ?? null,
          source: 'osm',
        });
      }
      setOsmPlaces(items);
      setShowPlaces(true);
      setPanelTab('PLACES');
      setMsg(`Berhasil memuat ${items.length} tempat/toko dari peta OpenStreetMap Nunukan.`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Gagal memuat tempat dari OpenStreetMap');
    } finally {
      setLoadingOsm(false);
    }
  }

  async function onAddPlace(e: FormEvent) {
    e.preventDefault();
    const pt = parseLocation(placeCoord);
    if (!pt) {
      setMsg('Koordinat tidak valid. Klik langsung di peta atau tempel koordinat / link Google Maps.');
      return;
    }
    try {
      await addDoc(collection(getFirebaseDb(), 'places'), {
        name: placeName.trim(),
        category: placeCategory,
        lat: pt.lat,
        lng: pt.lng,
        address: placeAddress.trim() || null,
        createdAt: serverTimestamp(),
      });
      setPlaceName('');
      setPlaceAddress('');
      setPlaceCoord('');
      setShowAddPlace(false);
      setFocusPoint({ lat: pt.lat, lng: pt.lng, zoom: 16 });
      setMsg('Tempat baru berhasil ditambahkan ke peta GasTech!');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Gagal menambahkan tempat');
    }
  }

  async function onDeletePlace(id: string) {
    await deleteDoc(doc(getFirebaseDb(), 'places', id));
  }

  async function onRefreshTracker() {
    setRefreshing(true);
    try {
      // 1. Kirim ping GPS on-demand (silent FCM) ke semua kurir online agar melaporkan posisi terkini
      let pingedCount = 0;
      try {
        const idToken = await getFirebaseAuth().currentUser?.getIdToken();
        if (idToken) {
          const resp = await fetch('https://gastech-wa-webhook.vercel.app/api/wa-send', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ action: 'ping-couriers-gps' }),
          });
          if (resp.ok) {
            const j = (await resp.json()) as { pinged?: number };
            pingedCount = Number(j.pinged ?? 0);
          }
        }
      } catch {
        // Tetap lanjut refresh data Firestore meski ping gagal
      }

      if (pingedCount > 0) {
        await new Promise((r) => setTimeout(r, 2500));
      }

      const db = getFirebaseDb();
      const [cSnap, oSnap, pSnap] = await Promise.all([
        getDocs(collection(db, 'couriers')),
        getDocs(collection(db, 'orders')),
        getDocs(collection(db, 'places')),
      ]);
      const nextCouriers = cSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<TrackerCourier, 'id'>),
      }));
      const nextOrders = oSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<OrderDoc, 'id'>),
      }));
      const nextPlaces = pSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name ?? ''),
          category: (data.category as PlaceCategory) ?? 'OTHER',
          lat: Number(data.lat),
          lng: Number(data.lng),
          address: data.address ?? null,
          source: 'custom' as const,
        };
      });
      const now = Date.now();
      setNowMs(now);
      setCouriers(nextCouriers);
      setOrders(nextOrders);
      setCustomPlaces(nextPlaces);
      const online = nextCouriers.filter((c) => Boolean(c.isOnline)).length;
      const active = nextOrders.filter(
        (o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED',
      ).length;
      const time = new Date().toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setMsg(
        `Tracker diperbarui pukul ${time}${pingedCount > 0 ? ` • ping GPS terkirim ke ${pingedCount} kurir` : ''} (${online} kurir online, ${active} order aktif).`,
      );
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Gagal me-refresh data tracker');
    } finally {
      setRefreshing(false);
    }
  }

  function copyCoord(lat: number, lng: number, name: string) {
    navigator.clipboard?.writeText(`${lat}, ${lng}`);
    setMsg(`Koordinat ${name} (${lat}, ${lng}) disalin — siap tempel di Order WA!`);
  }

  return (
    <AdminShell>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#111111]">Live Tracker & Peta Tempat</h1>
          <p className="text-sm text-zinc-500">
            Pantau kurir realtime beserta daftar toko, tempat makan, SPBU, dan lokasi penting di
            Nunukan.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void onRefreshTracker()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:bg-zinc-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#d32f2f] ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Memperbarui...' : 'Refresh Tracker'}
          </button>
          <button
            type="button"
            disabled={loadingOsm}
            onClick={() => void loadOsmPlaces()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
            {loadingOsm ? 'Memuat...' : 'Muat Toko & Makan (OSM)'}
          </button>
          <button
            type="button"
            onClick={() => {
              setPanelTab('PLACES');
              setShowAddPlace((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#d32f2f] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#b71c1c]"
          >
            <Plus className="h-3.5 w-3.5" /> Tambah Tempat
          </button>
        </div>
      </div>

      {msg && (
        <div className="mb-4 flex items-center justify-between rounded-lg bg-zinc-900 px-4 py-2 text-xs text-white">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="text-zinc-400 hover:text-white">
            Tutup
          </button>
        </div>
      )}

      {showAddPlace && (
        <form
          onSubmit={onAddPlace}
          className="mb-4 grid gap-3 rounded-xl border-2 border-[#d32f2f] bg-white p-4 sm:grid-cols-2 lg:grid-cols-5"
        >
          <input
            required
            placeholder="Nama toko / tempat makan *"
            value={placeName}
            onChange={(e) => setPlaceName(e.target.value)}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-xs"
          />
          <select
            value={placeCategory}
            onChange={(e) => setPlaceCategory(e.target.value as PlaceCategory)}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-xs"
          >
            <option value="FOOD">🍽️ Tempat Makan</option>
            <option value="SHOP">🛍️ Toko / Warung</option>
            <option value="FUEL">⛽ SPBU</option>
            <option value="HEALTH">🏥 Kesehatan</option>
            <option value="OTHER">📍 Lainnya</option>
          </select>
          <input
            placeholder="Alamat / patokan (opsional)"
            value={placeAddress}
            onChange={(e) => setPlaceAddress(e.target.value)}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-xs"
          />
          <input
            required
            placeholder="Klik di peta atau tempel koordinat *"
            value={placeCoord}
            onChange={(e) => setPlaceCoord(e.target.value)}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-xs"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 rounded-lg bg-[#d32f2f] px-3 py-2 text-xs font-semibold text-white hover:bg-[#b71c1c]"
            >
              Simpan
            </button>
            <button
              type="button"
              onClick={() => setShowAddPlace(false)}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-xs"
            >
              Batal
            </button>
          </div>
          <div className="text-[11px] text-[#d32f2f] sm:col-span-2 lg:col-span-5">
            Tips: klik langsung titik lokasi di peta di bawah untuk mengisi koordinat otomatis.
          </div>
        </form>
      )}

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-zinc-200 bg-white px-4 py-3">
          <div className="text-xs text-zinc-500">Kurir Online</div>
          <div className="text-xl font-bold text-green-700">
            {onlineCount} / {couriers.length}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white px-4 py-3">
          <div className="text-xs text-zinc-500">Order Aktif di Peta</div>
          <div className="text-xl font-bold text-[#d32f2f]">{activeOrders.length} order</div>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white px-4 py-3">
          <div className="text-xs text-zinc-500">Tempat & Toko di Peta</div>
          <div className="text-xl font-bold text-[#111111]">
            {allPlaces.length} lokasi{' '}
            <button
              type="button"
              onClick={() => setShowPlaces((v) => !v)}
              className="ml-2 text-xs font-semibold text-[#d32f2f] underline"
            >
              {showPlaces ? 'Sembunyikan' : 'Tampilkan'}
            </button>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <LiveTrackerMap
            couriers={visibleCouriers}
            activeOrders={activeOrders}
            places={filteredPlaces}
            showPlaces={showPlaces}
            focusPoint={focusPoint}
            pickMode={showAddPlace}
            onMapClick={(lat, lng) => setPlaceCoord(`${lat}, ${lng}`)}
          />
          <div className="mt-2 flex flex-wrap gap-4 text-xs text-zinc-500">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-green-600" /> Online
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#d32f2f]" /> Sedang Antar
            </span>
            <span>🍽️ Makan</span>
            <span>🛍️ Toko</span>
            <span>⛽ SPBU</span>
            <span>🏥 Kesehatan</span>
          </div>
        </div>

        <div className="flex max-h-[560px] flex-col rounded-xl border border-zinc-200 bg-white lg:col-span-4">
          {/* Switcher Tab Panel Kanan */}
          <div className="grid grid-cols-2 border-b border-zinc-200 p-1.5">
            <button
              type="button"
              onClick={() => setPanelTab('COURIERS')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold ${
                panelTab === 'COURIERS' ? 'bg-[#111111] text-white' : 'text-zinc-600'
              }`}
            >
              <Navigation className="h-3.5 w-3.5" /> Kurir ({visibleCouriers.length})
            </button>
            <button
              type="button"
              onClick={() => setPanelTab('PLACES')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold ${
                panelTab === 'PLACES' ? 'bg-[#d32f2f] text-white' : 'text-zinc-600'
              }`}
            >
              <Store className="h-3.5 w-3.5" /> Tempat ({filteredPlaces.length})
            </button>
          </div>

          {panelTab === 'COURIERS' ? (
            <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setOnlyOnline((v) => !v)}
                  className="text-xs font-semibold text-[#d32f2f]"
                >
                  {onlyOnline ? 'Tampilkan Semua Kurir' : 'Filter Online Saja'}
                </button>
              </div>
              {visibleCouriers.length === 0 && (
                <div className="py-8 text-center text-xs text-zinc-400">Tidak ada kurir.</div>
              )}
              {visibleCouriers.map((c) => {
                const rawCourier = couriers.find((x) => x.id === c.id) ?? c;
                const presence = getCourierPresence(rawCourier, nowMs);
                const ord = orderByCourier.get(c.id);
                const hasGps = typeof c.lastLat === 'number' && typeof c.lastLng === 'number';
                return (
                  <div
                    key={c.id}
                    onClick={() =>
                      hasGps && setFocusPoint({ lat: c.lastLat!, lng: c.lastLng!, zoom: 15 })
                    }
                    className={`rounded-lg border border-zinc-200 p-3 transition hover:border-zinc-400 ${
                      hasGps ? 'cursor-pointer' : 'opacity-75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-[#111111]">
                        {c.vehicleType === 'CAR' ? '🚗 ' : '🛵 '}
                        {c.name}
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          ord
                            ? 'bg-[#d32f2f] text-white'
                            : presence.state === 'LIVE'
                              ? 'bg-green-100 text-green-700'
                              : presence.state === 'STALE'
                                ? 'bg-amber-100 text-amber-800'
                                : presence.state === 'LOST'
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-zinc-100 text-zinc-500'
                        }`}
                      >
                        {ord
                          ? 'ANTAR'
                          : presence.state === 'LIVE'
                            ? 'ONLINE'
                            : presence.state === 'STALE'
                              ? 'SINYAL LEMAH'
                              : presence.state === 'LOST'
                                ? 'TERPUTUS'
                                : 'OFFLINE'}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-xs text-zinc-500">
                      <span>
                        {c.plate || '-'} • {c.phone}
                      </span>
                      <span className="text-[10px] font-medium text-zinc-400">
                        {presence.agoText}
                      </span>
                    </div>
                    {presence.state === 'LOST' && (
                      <div className="mt-1.5 flex items-center justify-between rounded bg-red-50 px-2 py-1 text-[11px] text-red-800">
                        <span>APK tidak merespons &gt; 5 mnt</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void forceSetOffline(c.id, c.name);
                          }}
                          className="font-bold underline"
                        >
                          Set Offline
                        </button>
                      </div>
                    )}
                    {ord && (
                      <div className="mt-1.5 rounded bg-zinc-900 px-2 py-1 text-[11px] text-white">
                        {ord.code} • {STATUS_LABEL[ord.status] ?? ord.status}
                      </div>
                    )}
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-500">
                      <span>
                        {hasGps
                          ? `${c.lastLat!.toFixed(4)}, ${c.lastLng!.toFixed(4)}`
                          : 'Belum ada sinyal GPS'}
                      </span>
                      {hasGps && (
                        <a
                          href={`https://maps.google.com/?q=${c.lastLat},${c.lastLng}`}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-0.5 font-semibold text-[#d32f2f]"
                        >
                          Maps <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-1 flex-col overflow-hidden p-3">
              <input
                value={placeSearch}
                onChange={(e) => setPlaceSearch(e.target.value)}
                placeholder="Cari nama toko, warung, tempat makan..."
                className="mb-2 w-full rounded-lg border border-zinc-300 px-3 py-1.5 text-xs"
              />
              <div className="mb-2 flex flex-wrap gap-1">
                {(['ALL', 'FOOD', 'SHOP', 'FUEL', 'HEALTH', 'OTHER'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setPlaceCat(cat)}
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      placeCat === cat
                        ? 'bg-[#111111] text-white'
                        : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                    }`}
                  >
                    {cat === 'ALL'
                      ? 'Semua'
                      : `${PLACE_CATEGORY_META[cat].emoji} ${PLACE_CATEGORY_META[cat].label}`}
                  </button>
                ))}
              </div>

              <div className="flex-1 space-y-2 overflow-y-auto">
                {filteredPlaces.length === 0 && (
                  <div className="py-8 text-center text-xs text-zinc-400">
                    Belum ada tempat tampil. Klik <b>Muat Toko &amp; Makan (OSM)</b> atau{' '}
                    <b>+ Tambah Tempat</b>.
                  </div>
                )}
                {filteredPlaces.map((p) => {
                  const meta = PLACE_CATEGORY_META[p.category];
                  return (
                    <div
                      key={p.id}
                      onClick={() => setFocusPoint({ lat: p.lat, lng: p.lng, zoom: 16 })}
                      className="cursor-pointer rounded-lg border border-zinc-200 p-2.5 hover:border-[#d32f2f]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold text-[#111111]">
                          {meta.emoji} {p.name}
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            title="Salin koordinat"
                            onClick={(e) => {
                              e.stopPropagation();
                              copyCoord(p.lat, p.lng, p.name);
                            }}
                            className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-[#111111]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          {p.source === 'custom' && (
                            <button
                              type="button"
                              title="Hapus tempat"
                              onClick={(e) => {
                                e.stopPropagation();
                                void onDeletePlace(p.id);
                              }}
                              className="rounded p-1 text-zinc-400 hover:bg-red-50 hover:text-[#d32f2f]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {meta.label}
                        {p.address ? ` • ${p.address}` : ''}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
