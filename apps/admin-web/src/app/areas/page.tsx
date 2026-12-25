'use client';

import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { AdminShell } from '@/components/AdminShell';
import { getFirebaseDb } from '@/lib/firebase';
import { seedInitialData, type ServiceAreaDoc } from '@/lib/seed';

export default function AreasPage() {
  const [areas, setAreas] = useState<ServiceAreaDoc[]>([]);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const db = getFirebaseDb();
    return onSnapshot(collection(db, 'serviceAreas'), (snap) =>
      setAreas(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ServiceAreaDoc, 'id'>) }))),
    );
  }, []);

  async function onSeed() {
    setError('');
    setSeeding(true);
    try {
      await seedInitialData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengisi data wilayah');
    } finally {
      setSeeding(false);
    }
  }

  async function toggleActive(area: ServiceAreaDoc) {
    await updateDoc(doc(getFirebaseDb(), 'serviceAreas', area.id), { active: !area.active });
  }

  return (
    <AdminShell>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#111111]">Wilayah & Zona</h1>
          <p className="text-sm text-zinc-500">
            Order harus memiliki titik jemput dan tujuan di wilayah yang sama. Zona Dalam Kota
            menentukan tarif motor Rp10.000 vs Rp15.000.
          </p>
        </div>
        {areas.length === 0 && (
          <button
            type="button"
            disabled={seeding}
            onClick={() => void onSeed()}
            className="cursor-pointer rounded-lg bg-[#d32f2f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#b71c1c] disabled:opacity-60"
          >
            {seeding ? 'Mengisi...' : 'Isi Wilayah Nunukan & Sebatik'}
          </button>
        )}
      </div>

      {error && (
        <div className="mb-4 rounded-lg bg-red-50 px-4 py-2.5 text-xs text-[#d32f2f]">{error}</div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {areas.map((a) => (
          <div key={a.id} className="rounded-xl border border-zinc-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-[#111111]">{a.name}</h2>
                <p className="text-xs text-zinc-500">{a.polygon?.length ?? 0} titik batas wilayah</p>
              </div>
              <button
                onClick={() => void toggleActive(a)}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  a.active ? 'bg-green-100 text-green-700' : 'bg-zinc-200 text-zinc-600'
                }`}
              >
                {a.active ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <div className="mt-4 border-t border-zinc-100 pt-3">
              <div className="mb-2 text-xs font-semibold uppercase text-zinc-500">
                Zona Dalam Kota
              </div>
              {!a.zones || a.zones.length === 0 ? (
                <div className="text-xs text-zinc-400">
                  Belum ada zona Dalam Kota (semua order motor dihitung Luar Kota).
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {a.zones.map((z) => (
                    <li
                      key={z.id}
                      className="flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-[#111111]">{z.name}</span>
                      <span className="text-zinc-500">{z.polygon.length} titik</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ))}
      </div>
    </AdminShell>
  );
}
