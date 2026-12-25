'use client';

import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { MessageCircle } from 'lucide-react';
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

  useEffect(() => {
    const db = getFirebaseDb();
    return onSnapshot(collection(db, 'customers'), (snap) =>
      setCustomers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustomerDoc, 'id'>) }))),
    );
  }, []);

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

      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-3">Nama</th>
              <th className="px-4 py-3">Nomor WhatsApp</th>
              <th className="px-4 py-3"></th>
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
                  <a
                    href={buildWaLink(c.waNumber || c.id, `Halo Kak ${c.name || ''}, ada yang bisa GasTech bantu hari ini?`)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-green-600 px-3 py-1.5 text-xs font-semibold text-green-700 hover:bg-green-50"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> Chat WA
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
