'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import { ExternalLink, Navigation, RefreshCw } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import type { TrackerCourier } from '@/components/LiveTrackerMap';
import { getFirebaseDb } from '@/lib/firebase';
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

export default function TrackerPage() {
  const [couriers, setCouriers] = useState<TrackerCourier[]>([]);
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [onlyOnline, setOnlyOnline] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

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
    return () => {
      u1();
      u2();
    };
  }, []);

  const activeOrders = orders.filter((o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED');
  const orderByCourier = new Map<string, OrderDoc>();
  for (const o of activeOrders) {
    if (o.courierId) orderByCourier.set(o.courierId, o);
  }

  const visibleCouriers = onlyOnline ? couriers.filter((c) => c.isOnline) : couriers;
  const onlineCount = couriers.filter((c) => c.isOnline).length;
  const withGpsCount = couriers.filter(
    (c) => typeof c.lastLat === 'number' && typeof c.lastLng === 'number',
  ).length;

  async function simulateMove() {
    const target = couriers.find((c) => c.status === 'ACTIVE' && c.isOnline) ?? couriers[0];
    if (!target) {
      setMsg('Belum ada akun kurir untuk simulasi GPS.');
      return;
    }
    const baseLat = typeof target.lastLat === 'number' ? target.lastLat : 4.136;
    const baseLng = typeof target.lastLng === 'number' ? target.lastLng : 117.666;
    const nextLat = Number((baseLat + (Math.random() - 0.5) * 0.004).toFixed(6));
    const nextLng = Number((baseLng + (Math.random() - 0.5) * 0.004).toFixed(6));

    await updateDoc(doc(getFirebaseDb(), 'couriers', target.id), {
      lastLat: nextLat,
      lastLng: nextLng,
      lastSeenAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setFocusId(target.id);
    setMsg(`Posisi simulasi ${target.name} diperbarui ke ${nextLat}, ${nextLng}`);
  }

  return (
    <AdminShell>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#111111]">Live Tracker Kurir</h1>
          <p className="text-sm text-zinc-500">
            Pantau posisi GPS kurir dan rute order aktif secara realtime di Kabupaten Nunukan.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void simulateMove()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:bg-zinc-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Simulasi Gerak GPS
          </button>
          <button
            type="button"
            onClick={() => setOnlyOnline((v) => !v)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold ${
              onlyOnline
                ? 'bg-[#d32f2f] text-white'
                : 'border border-zinc-300 bg-white text-zinc-700'
            }`}
          >
            {onlyOnline ? 'Tampilkan Semua' : 'Hanya Online'}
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
          <div className="text-xs text-zinc-500">GPS Terdeteksi</div>
          <div className="text-xl font-bold text-[#111111]">{withGpsCount} kurir</div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <LiveTrackerMap
            couriers={visibleCouriers}
            activeOrders={activeOrders}
            focusCourierId={focusId}
          />
          <div className="mt-2 flex flex-wrap gap-4 text-xs text-zinc-500">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-green-600" /> Online (Siaga)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#d32f2f]" /> Sedang Antar Order
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-zinc-500" /> Offline
            </span>
          </div>
        </div>

        <div className="max-h-[560px] space-y-2.5 overflow-y-auto rounded-xl border border-zinc-200 bg-white p-4 lg:col-span-4">
          <div className="flex items-center gap-1.5 text-sm font-bold text-[#111111]">
            <Navigation className="h-4 w-4 text-[#d32f2f]" /> Daftar Kurir ({visibleCouriers.length})
          </div>
          {visibleCouriers.length === 0 && (
            <div className="py-8 text-center text-xs text-zinc-400">Tidak ada kurir.</div>
          )}
          {visibleCouriers.map((c) => {
            const ord = orderByCourier.get(c.id);
            const hasGps = typeof c.lastLat === 'number' && typeof c.lastLng === 'number';
            return (
              <div
                key={c.id}
                onClick={() => hasGps && setFocusId(c.id)}
                className={`rounded-lg border p-3 transition ${
                  focusId === c.id
                    ? 'border-[#d32f2f] bg-red-50/40'
                    : 'border-zinc-200 hover:border-zinc-400'
                } ${hasGps ? 'cursor-pointer' : 'opacity-75'}`}
              >
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-[#111111]">
                    {c.vehicleType === 'CAR' ? '🚗 ' : '🛵 '}
                    {c.name}
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      ord
                        ? 'bg-[#d32f2f] text-white'
                        : c.isOnline
                          ? 'bg-green-100 text-green-700'
                          : 'bg-zinc-100 text-zinc-500'
                    }`}
                  >
                    {ord ? 'ANTAR' : c.isOnline ? 'ONLINE' : 'OFFLINE'}
                  </span>
                </div>
                <div className="mt-0.5 text-xs text-zinc-500">
                  {c.plate || '-'} • {c.phone}
                </div>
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
      </div>
    </AdminShell>
  );
}
