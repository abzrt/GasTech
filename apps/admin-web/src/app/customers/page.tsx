'use client';

import { useEffect, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import { MessageCircle, Pencil, Trash2 } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { getFirebaseDb } from '@/lib/firebase';
import { buildWaLink } from '@/lib/orders';

interface CustomerDoc {
  id: string;
  waNumber: string;
  name?: string;
}

export default function CustomersPage() {
  const [customers, setCustomers] = useState<CustomerDoc[]>([]);
  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    const db = getFirebaseDb();
    return onSnapshot(collection(db, 'customers'), (snap) =>
      setCustomers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustomerDoc, 'id'>) }))),
    );
  }, []);

  async function onEdit(c: CustomerDoc) {
    const nextName = window.prompt('Ubah nama pelanggan:', c.name ?? '');
    if (nextName === null) return;
    try {
      await updateDoc(doc(getFirebaseDb(), 'customers', c.id), {
        name: nextName.trim(),
        updatedAt: serverTimestamp(),
      });
      setMsg(`Nama pelanggan ${c.waNumber || c.id} diperbarui.`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Gagal mengubah pelanggan');
    }
  }

  async function onDelete(c: CustomerDoc) {
    if (!window.confirm(`Hapus data pelanggan ${c.name || c.waNumber || c.id}?`)) return;
    try {
      await deleteDoc(doc(getFirebaseDb(), 'customers', c.id));
      setMsg(`Pelanggan ${c.name || c.waNumber || c.id} berhasil dihapus.`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Gagal menghapus pelanggan');
    }
  }

  const filtered = customers.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (c.name ?? '').toLowerCase().includes(q) || (c.waNumber ?? c.id).includes(q);
  });

  return (
    <AdminShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#111111]">Pelanggan WhatsApp</h1>
          <p className="text-sm text-zinc-500">
            Tersimpan otomatis setiap kali admin memasukkan order baru.
          </p>
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama atau nomor WA..."
          className="w-64 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
        />
      </div>

      {msg && (
        <div className="mb-4 flex items-center justify-between rounded-lg bg-zinc-900 px-4 py-2 text-xs text-white">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="text-zinc-400 hover:text-white">
            Tutup
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-3">Nama</th>
              <th className="px-4 py-3">Nomor WhatsApp</th>
              <th className="px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {filtered.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-8 text-center text-zinc-400">
                  Belum ada data pelanggan.
                </td>
              </tr>
            )}
            {filtered.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 font-medium text-[#111111]">{c.name || '-'}</td>
                <td className="px-4 py-3 text-zinc-600">{c.waNumber || c.id}</td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-1">
                    <a
                      href={buildWaLink(c.waNumber || c.id, `Halo Kak ${c.name || ''}, ada yang bisa GasTech bantu hari ini?`)}
                      target="_blank"
                      rel="noreferrer"
                      title="Chat WA pelanggan"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-green-200 text-green-700 hover:bg-green-50"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                    </a>
                    <button
                      type="button"
                      title="Edit nama pelanggan"
                      onClick={() => void onEdit(c)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-700 hover:bg-zinc-100"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Hapus pelanggan"
                      onClick={() => void onDelete(c)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 text-[#d32f2f] hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
