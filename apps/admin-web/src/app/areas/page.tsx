'use client';

import { useEffect, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { Pencil, Trash2 } from 'lucide-react';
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

  async function onEditName(area: ServiceAreaDoc) {
    const next = window.prompt('Ubah nama wilayah:', area.name);
    if (next === null || !next.trim()) return;
    setError('');
    try {
      await updateDoc(doc(getFirebaseDb(), 'serviceAreas', area.id), { name: next.trim() });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah wilayah');
    }
  }

  async function onDelete(area: ServiceAreaDoc) {
    if (!window.confirm(`Hapus wilayah "${area.name}"?`)) return;
    setError('');
    try {
      await deleteDoc(doc(getFirebaseDb(), 'serviceAreas', area.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus wilayah');
    }
  }

  return (
    <AdminShell>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#111111]">Wilayah Layanan</h1>
          <p className="text-sm text-zinc-500">
            Order harus memiliki titik jemput dan tujuan di wilayah yang sama. Status dalam atau
            luar kota ditentukan oleh kurir.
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
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-[#111111]">{a.name}</h2>
                <p className="text-xs text-zinc-500">{a.polygon?.length ?? 0} titik batas wilayah</p>
              </div>
              <button
                onClick={() => void toggleActive(a)}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold ${
                  a.active ? 'bg-green-100 text-green-700' : 'bg-zinc-200 text-zinc-600'
                }`}
              >
                {a.active ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>
            <div className="mt-3 flex items-center gap-2 border-t border-zinc-100 pt-3">
              <button
                type="button"
                onClick={() => void onEditName(a)}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                <Pencil className="h-3 w-3" /> Edit Nama
              </button>
              <button
                type="button"
                onClick={() => void onDelete(a)}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-[#d32f2f] hover:bg-red-50"
              >
                <Trash2 className="h-3 w-3" /> Hapus
              </button>
            </div>
          </div>
        ))}
      </div>
    </AdminShell>
  );
}
