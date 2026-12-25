'use client';

import { FormEvent, useEffect, useState } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { AdminShell } from '@/components/AdminShell';
import { getFirebaseDb } from '@/lib/firebase';
import {
  calcCommission,
  haversineKm,
  parseLocation,
  pointInPolygon,
  rupiah,
  ZONE_CLASS_LABEL,
} from '@/lib/geo';
import { DEFAULT_SETTINGS, type AppSettings, type ServiceAreaDoc } from '@/lib/seed';

interface Quote {
  areaName: string;
  zoneClass: 'CITY' | 'OUTSIDE' | 'CUSTOM';
  distanceKm: number;
  fare: number;
  commission: number;
  courierNet: number;
  commissionPercent: number;
}

export default function TariffPage() {
  const [areas, setAreas] = useState<ServiceAreaDoc[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [vehicleType, setVehicleType] = useState<'MOTOR' | 'CAR'>('MOTOR');
  const [pickupText, setPickupText] = useState('4.135, 117.665');
  const [dropoffText, setDropoffText] = useState('4.142, 117.672');
  const [customFare, setCustomFare] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const db = getFirebaseDb();
    const u1 = onSnapshot(collection(db, 'serviceAreas'), (snap) =>
      setAreas(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ServiceAreaDoc, 'id'>) }))),
    );
    const u2 = onSnapshot(doc(db, 'settings', 'app'), (snap) => {
      if (snap.exists()) setSettings({ ...DEFAULT_SETTINGS, ...(snap.data() as Partial<AppSettings>) });
    });
    return () => {
      u1();
      u2();
    };
  }, []);

  function locate(lat: number, lng: number) {
    for (const a of areas) {
      if (!a.active || !pointInPolygon(lat, lng, a.polygon ?? [])) continue;
      const inCity = (a.zones ?? []).some((z) => pointInPolygon(lat, lng, z.polygon ?? []));
      return { areaId: a.id, areaName: a.name, inCity };
    }
    return null;
  }

  function onCheck(e: FormEvent) {
    e.preventDefault();
    setError('');
    setQuote(null);
    const p = parseLocation(pickupText);
    const d = parseLocation(dropoffText);
    if (!p) return setError('Format lokasi jemput tidak dikenali.');
    if (!d) return setError('Format lokasi tujuan tidak dikenali.');

    const pickup = locate(p.lat, p.lng);
    const dropoff = locate(d.lat, d.lng);
    if (!pickup) return setError('Titik jemput di luar wilayah layanan GasTech.');
    if (!dropoff) return setError('Titik tujuan di luar wilayah layanan GasTech.');
    if (pickup.areaId !== dropoff.areaId) {
      return setError(`Order antar wilayah tidak dilayani (${pickup.areaName} → ${dropoff.areaName}).`);
    }

    let zoneClass: Quote['zoneClass'];
    let fare: number;
    const custom = Number(customFare || 0);

    if (vehicleType === 'CAR') {
      if (custom <= 0) return setError('Tarif mobil wajib diisi sesuai kesepakatan.');
      zoneClass = 'CUSTOM';
      fare = custom;
    } else {
      zoneClass = pickup.inCity && dropoff.inCity ? 'CITY' : 'OUTSIDE';
      fare = zoneClass === 'CITY' ? settings.tariffMotorCity : settings.tariffMotorOutside;
      if (custom > 0) fare = custom;
    }

    const commission = calcCommission(fare, settings.commissionPercent);
    const distanceKm = Math.round(haversineKm(p.lat, p.lng, d.lat, d.lng) * 10) / 10;
    setQuote({
      areaName: pickup.areaName,
      zoneClass,
      distanceKm,
      fare,
      commission,
      courierNet: fare - commission,
      commissionPercent: settings.commissionPercent,
    });
  }

  return (
    <AdminShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-[#111111]">Cek Tarif & Zona</h1>
        <p className="text-sm text-zinc-500">
          Tempel koordinat atau link Google Maps dari WhatsApp pelanggan untuk menghitung ongkos.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <form onSubmit={onCheck} className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Kendaraan</label>
            <div className="flex gap-2">
              {(['MOTOR', 'CAR'] as const).map((v) => (
                <button
                  type="button"
                  key={v}
                  onClick={() => setVehicleType(v)}
                  className={`flex-1 rounded-lg border py-2 text-sm font-semibold ${
                    vehicleType === v
                      ? 'border-[#d32f2f] bg-[#d32f2f] text-white'
                      : 'border-zinc-300 bg-white text-zinc-700'
                  }`}
                >
                  {v === 'MOTOR' ? 'Motor' : 'Mobil (Custom)'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">
              Lokasi Jemput (koordinat / link Google Maps)
            </label>
            <input
              value={pickupText}
              onChange={(e) => setPickupText(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">
              Lokasi Tujuan (koordinat / link Google Maps)
            </label>
            <input
              value={dropoffText}
              onChange={(e) => setDropoffText(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">
              {vehicleType === 'CAR' ? 'Tarif Kesepakatan (wajib) *' : 'Override Tarif (opsional)'}
            </label>
            <input
              type="number"
              min={0}
              required={vehicleType === 'CAR'}
              value={customFare}
              onChange={(e) => setCustomFare(e.target.value)}
              placeholder={vehicleType === 'CAR' ? 'Contoh: 35000' : 'Kosongkan untuk otomatis'}
              className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>

          {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-[#d32f2f]">{error}</div>}

          <button
            type="submit"
            className="w-full rounded-lg bg-[#d32f2f] py-2.5 text-sm font-semibold text-white hover:bg-[#b71c1c]"
          >
            Hitung Tarif
          </button>
        </form>

        <div className="rounded-xl border border-zinc-200 bg-white p-5">
          <h2 className="mb-4 font-semibold text-[#111111]">Hasil Perhitungan</h2>
          {!quote ? (
            <p className="text-sm text-zinc-400">Masukkan lokasi jemput & tujuan lalu klik Hitung Tarif.</p>
          ) : (
            <dl className="space-y-2.5 text-sm">
              <Row label="Wilayah" value={quote.areaName} />
              <Row label="Kategori Zona" value={ZONE_CLASS_LABEL[quote.zoneClass] ?? quote.zoneClass} />
              <Row label="Jarak garis lurus" value={`${quote.distanceKm} km`} />
              <div className="my-3 border-t border-zinc-200" />
              <Row label="Ongkos" value={rupiah(quote.fare)} strong />
              <Row label={`Komisi (${quote.commissionPercent}%)`} value={rupiah(quote.commission)} />
              <Row label="Pendapatan Bersih Kurir" value={rupiah(quote.courierNet)} />
            </dl>
          )}
        </div>
      </div>
    </AdminShell>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between">
      <dt className="text-zinc-500">{label}</dt>
      <dd className={strong ? 'text-lg font-bold text-[#d32f2f]' : 'font-medium text-[#111111]'}>
        {value}
      </dd>
    </div>
  );
}
