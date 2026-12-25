'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import { MapPin, RotateCcw, Save } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { getFirebaseDb } from '@/lib/firebase';
import type { LatLng } from '@/lib/geo';
import { seedInitialData, type ServiceAreaDoc } from '@/lib/seed';

const ZoneEditorMap = dynamic(
  () => import('@/components/ZoneEditorMap').then((m) => m.ZoneEditorMap),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[380px] items-center justify-center rounded-xl border border-zinc-200 bg-white text-sm text-zinc-400">
        Memuat peta editor zona...
      </div>
    ),
  },
);

export default function AreasPage() {
  const [areas, setAreas] = useState<ServiceAreaDoc[]>([]);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  // Editor Poligon Zona Dalam Kota
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);
  const [zoneName, setZoneName] = useState('Dalam Kota Nunukan');
  const [draftPoints, setDraftPoints] = useState<LatLng[]>([]);
  const [savingZone, setSavingZone] = useState(false);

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

  function startEditZone(area: ServiceAreaDoc) {
    setEditingAreaId(area.id);
    const existing = area.zones?.[0];
    setZoneName(existing?.name ?? `Dalam Kota ${area.name}`);
    setDraftPoints(existing?.polygon ?? []);
    setMsg('');
  }

  async function saveZone() {
    if (!editingAreaId) return;
    if (draftPoints.length < 3) {
      setError('Klik minimal 3 titik di peta untuk membentuk poligon Zona Dalam Kota.');
      return;
    }
    setSavingZone(true);
    setError('');
    try {
      await updateDoc(doc(getFirebaseDb(), 'serviceAreas', editingAreaId), {
        zones: [
          {
            id: `kota-${editingAreaId}`,
            name: zoneName.trim() || 'Zona Dalam Kota',
            polygon: draftPoints,
          },
        ],
        updatedAt: serverTimestamp(),
      });
      setMsg('Batas Zona Dalam Kota berhasil disimpan!');
      setEditingAreaId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan zona');
    } finally {
      setSavingZone(false);
    }
  }

  const editingArea = areas.find((a) => a.id === editingAreaId) ?? null;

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
      {msg && (
        <div className="mb-4 rounded-lg bg-green-50 px-4 py-2.5 text-xs text-green-700">{msg}</div>
      )}

      {editingArea && (
        <div className="mb-6 rounded-xl border-2 border-[#d32f2f] bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-[#111111]">
                Editor Zona Dalam Kota — {editingArea.name}
              </h2>
              <p className="text-xs text-zinc-500">
                Klik titik-titik di peta untuk menggambar batas poligon merah ({draftPoints.length}{' '}
                titik).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={zoneName}
                onChange={(e) => setZoneName(e.target.value)}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs"
                placeholder="Nama zona"
              />
              <button
                type="button"
                onClick={() => setDraftPoints((p) => p.slice(0, -1))}
                className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs hover:bg-zinc-50"
              >
                Undo Titik
              </button>
              <button
                type="button"
                onClick={() => setDraftPoints([])}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs hover:bg-zinc-50"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </button>
              <button
                type="button"
                disabled={savingZone}
                onClick={() => void saveZone()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#d32f2f] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#b71c1c]"
              >
                <Save className="h-3.5 w-3.5" /> {savingZone ? 'Menyimpan...' : 'Simpan Zona'}
              </button>
              <button
                type="button"
                onClick={() => setEditingAreaId(null)}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs"
              >
                Batal
              </button>
            </div>
          </div>
          <ZoneEditorMap
            areaPolygon={editingArea.polygon ?? []}
            draftPoints={draftPoints}
            onAddPoint={(pt) => setDraftPoints((prev) => [...prev, pt])}
          />
        </div>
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
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase text-zinc-500">
                  Zona Dalam Kota
                </span>
                <button
                  type="button"
                  onClick={() => startEditZone(a)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#d32f2f] hover:underline"
                >
                  <MapPin className="h-3.5 w-3.5" /> Gambar / Edit di Peta
                </button>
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
