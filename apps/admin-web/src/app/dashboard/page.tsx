'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { Bike, MapPin, ClipboardList, Wallet, Sparkles } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { useAuth } from '@/lib/auth';
import { getFirebaseDb } from '@/lib/firebase';
import { rupiah } from '@/lib/geo';
import type { OrderDoc } from '@/lib/orders';
import { isCourierTrulyOnline } from '@/lib/places';
import { DEFAULT_SETTINGS, seedInitialData, type AppSettings } from '@/lib/seed';

interface CourierRow {
  id: string;
  isOnline?: boolean;
  lastSeenAt?: { seconds: number } | null;
  vehicleType?: 'MOTOR' | 'CAR';
}

interface AreaRow {
  id: string;
  active?: boolean;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [couriers, setCouriers] = useState<CourierRow[]>([]);
  const [areas, setAreas] = useState<AreaRow[]>([]);
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [seeding, setSeeding] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const db = getFirebaseDb();
    const u1 = onSnapshot(collection(db, 'couriers'), (snap) =>
      setCouriers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CourierRow, 'id'>) }))),
    );
    const u2 = onSnapshot(collection(db, 'serviceAreas'), (snap) =>
      setAreas(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AreaRow, 'id'>) }))),
    );
    const u3 = onSnapshot(collection(db, 'orders'), (snap) =>
      setOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrderDoc, 'id'>) }))),
    );
    const u4 = onSnapshot(doc(db, 'settings', 'app'), (snap) => {
      if (snap.exists()) setSettings({ ...DEFAULT_SETTINGS, ...(snap.data() as Partial<AppSettings>) });
    });
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, []);

  async function onSeed() {
    setSeeding(true);
    try {
      await seedInitialData();
    } finally {
      setSeeding(false);
    }
  }

  const online = couriers.filter((c) => isCourierTrulyOnline(c, nowMs)).length;
  const activeOrders = orders.filter((o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED').length;
  const needSettle = orders.filter(
    (o) => o.payment?.status === 'PAID' && o.status === 'COMPLETED' && !o.settled,
  ).length;
  const totalCommission = orders
    .filter((o) => o.payment?.status === 'PAID')
    .reduce((s, o) => s + (o.commission ?? 0), 0);

  // Grafik 7 hari terakhir
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const key = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric' });
    return { key, label, count: 0, revenue: 0 };
  });
  const dayMap = new Map(last7Days.map((d) => [d.key, d]));
  const courierStats = new Map<string, { name: string; count: number; revenue: number }>();

  for (const o of orders) {
    if (o.status === 'CANCELLED') continue;
    const sec = o.createdAt?.seconds;
    if (sec) {
      const k = new Date(sec * 1000).toISOString().slice(0, 10);
      const bucket = dayMap.get(k);
      if (bucket) {
        bucket.count += 1;
        bucket.revenue += o.fare ?? 0;
      }
    }
    if (o.status === 'COMPLETED' && o.courierId) {
      const prev = courierStats.get(o.courierId) ?? {
        name: o.courierName ?? 'Kurir',
        count: 0,
        revenue: 0,
      };
      prev.count += 1;
      prev.revenue += o.fare ?? 0;
      courierStats.set(o.courierId, prev);
    }
  }
  const maxDayCount = Math.max(1, ...last7Days.map((d) => d.count));
  const topCouriers = Array.from(courierStats.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  return (
    <AdminShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#111111]">Dashboard</h1>
          <p className="text-sm text-zinc-500">
            Ringkasan operasional realtime GasTech • gastech.my.id
          </p>
        </div>
        {areas.length === 0 && user?.role === 'OWNER' && (
          <button
            onClick={onSeed}
            disabled={seeding}
            className="flex items-center gap-2 rounded-lg bg-[#d32f2f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#b71c1c]"
          >
            <Sparkles className="h-4 w-4" />
            {seeding ? 'Mengisi...' : 'Isi Data Awal (Nunukan & Sebatik)'}
          </button>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Order Aktif" value={`${activeOrders} order`} accent />
        <StatCard label="Kurir Online" value={`${online} / ${couriers.length}`} />
        <StatCard label="Perlu Catat Saldo" value={`${needSettle} order`} />
        <StatCard label={`Total Komisi (${settings.commissionPercent}%)`} value={rupiah(totalCommission)} />
      </div>

      {/* Grafik 7 Hari Terakhir & Top Kurir */}
      <div className="mt-6 grid gap-4 lg:grid-cols-12">
        <div className="rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-8">
          <h2 className="mb-4 text-sm font-bold text-[#111111]">Order &amp; Omzet 7 Hari Terakhir</h2>
          <div className="grid h-44 grid-cols-7 items-end gap-2">
            {last7Days.map((d) => {
              const hPct = Math.max(8, Math.round((d.count / maxDayCount) * 100));
              return (
                <div key={d.key} className="flex h-full flex-col items-center justify-end gap-1">
                  <div className="text-[10px] font-bold text-[#d32f2f]">{d.count}</div>
                  <div
                    style={{ height: `${hPct}%` }}
                    title={`${d.label}: ${d.count} order • ${rupiah(d.revenue)}`}
                    className="w-full max-w-[36px] rounded-t-md bg-[#d32f2f] transition-all"
                  />
                  <div className="text-[10px] text-zinc-500">{d.label}</div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-4">
          <h2 className="mb-3 text-sm font-bold text-[#111111]">Top Kurir (Order Selesai)</h2>
          {topCouriers.length === 0 ? (
            <p className="text-xs text-zinc-400">Belum ada order selesai.</p>
          ) : (
            <ul className="space-y-2.5">
              {topCouriers.map((c, idx) => (
                <li key={idx} className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#111111]">
                    {idx + 1}. {c.name}
                  </span>
                  <span className="text-zinc-500">
                    <strong className="text-[#d32f2f]">{c.count}</strong> order • {rupiah(c.revenue)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <QuickCard
          href="/orders"
          icon={<ClipboardList className="h-5 w-5 text-[#d32f2f]" />}
          title="Order WhatsApp"
          desc="Input order cepat dari WA, kirim template pesan, dan assign kurir."
        />
        <QuickCard
          href="/payments"
          icon={<Wallet className="h-5 w-5 text-[#d32f2f]" />}
          title="Pembayaran Realtime"
          desc="Pantau tombol Sudah Bayar dari kurir dan catat saldo ledger."
        />
        <QuickCard
          href="/couriers"
          icon={<Bike className="h-5 w-5 text-[#d32f2f]" />}
          title="Kelola Kurir"
          desc="Buat akun kurir motor/mobil, pantau status online dan saldo."
        />
        <QuickCard
          href="/areas"
          icon={<MapPin className="h-5 w-5 text-[#d32f2f]" />}
          title="Wilayah & Zona"
          desc="Atur batas Pulau Nunukan, Sebatik, dan zona Dalam Kota."
        />
      </div>
    </AdminShell>
  );
}

function StatCard({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-5">
      <div className="text-xs font-medium text-zinc-500">{label}</div>
      <div className={`mt-2 text-2xl font-bold ${accent ? 'text-[#d32f2f]' : 'text-[#111111]'}`}>
        {value}
      </div>
    </div>
  );
}

function QuickCard({
  href,
  icon,
  title,
  desc,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <Link
      href={href}
      className="rounded-xl border border-zinc-200 bg-white p-5 transition hover:border-[#d32f2f]"
    >
      <div className="mb-3">{icon}</div>
      <div className="font-semibold text-[#111111]">{title}</div>
      <p className="mt-1 text-xs text-zinc-500">{desc}</p>
    </Link>
  );
}
