'use client';

import { FormEvent, useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Pencil, Plus, Power, ShieldCheck, Trash2 } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { useAuth, type AdminRole } from '@/lib/auth';
import { createCourierAuthAccount, getFirebaseDb } from '@/lib/firebase';

interface AdminDoc {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  active: boolean;
}

const ROLE_LABEL: Record<AdminRole, string> = {
  OWNER: 'Owner (Akses Penuh)',
  ADMIN: 'Admin / Operator (Order & Kurir)',
  FINANCE: 'Finance (Pembayaran & Saldo)',
};

export default function AdminsPage() {
  const { user } = useAuth();
  const [admins, setAdmins] = useState<AdminDoc[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'ADMIN' as AdminRole,
  });

  useEffect(() => {
    const db = getFirebaseDb();
    return onSnapshot(query(collection(db, 'admins'), orderBy('name')), (snap) =>
      setAdmins(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AdminDoc, 'id'>) }))),
    );
  }, []);

  const isOwner = user?.role === 'OWNER';

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    if (!isOwner) return;
    setError('');
    setBusy(true);
    try {
      const email = form.email.trim().toLowerCase();
      const uid = await createCourierAuthAccount(email, form.password);
      await setDoc(doc(getFirebaseDb(), 'admins', uid), {
        name: form.name.trim(),
        email,
        role: form.role,
        active: true,
        createdAt: serverTimestamp(),
      });
      setForm({ name: '', email: '', password: '', role: 'ADMIN' });
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah admin');
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(a: AdminDoc) {
    if (!isOwner || a.id === user?.uid) return;
    await updateDoc(doc(getFirebaseDb(), 'admins', a.id), {
      active: !a.active,
      updatedAt: serverTimestamp(),
    });
  }

  async function changeRole(a: AdminDoc, role: AdminRole) {
    if (!isOwner || a.id === user?.uid) return;
    await updateDoc(doc(getFirebaseDb(), 'admins', a.id), {
      role,
      updatedAt: serverTimestamp(),
    });
  }

  async function onEditName(a: AdminDoc) {
    if (!isOwner) return;
    const next = window.prompt('Ubah nama admin:', a.name);
    if (next === null || !next.trim()) return;
    await updateDoc(doc(getFirebaseDb(), 'admins', a.id), {
      name: next.trim(),
      updatedAt: serverTimestamp(),
    });
  }

  async function onDelete(a: AdminDoc) {
    if (!isOwner || a.id === user?.uid) return;
    if (!window.confirm(`Hapus akses admin "${a.name}" (${a.email})?`)) return;
    await deleteDoc(doc(getFirebaseDb(), 'admins', a.id));
  }

  return (
    <AdminShell>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#111111]">Manajemen Admin</h1>
          <p className="text-sm text-zinc-500">
            Tambah akun Admin/Operator atau Finance. Hanya role OWNER yang dapat mengubah.
          </p>
        </div>
        {isOwner && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="flex items-center gap-2 rounded-lg bg-[#d32f2f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#b71c1c]"
          >
            <Plus className="h-4 w-4" />
            Tambah Admin
          </button>
        )}
      </div>

      {showForm && isOwner && (
        <form
          onSubmit={onCreate}
          className="mb-6 grid gap-3 rounded-xl border border-zinc-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4"
        >
          <input
            required
            placeholder="Nama lengkap *"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
          <input
            type="email"
            required
            placeholder="Email login (misal: admin1@gastech.my.id) *"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
          <input
            type="password"
            required
            minLength={6}
            placeholder="Password (min 6 karakter) *"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
          <select
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value as AdminRole })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          >
            <option value="ADMIN">Admin / Operator</option>
            <option value="FINANCE">Finance</option>
            <option value="OWNER">Owner</option>
          </select>

          <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-4">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#d32f2f] px-5 py-2 text-sm font-semibold text-white hover:bg-[#b71c1c] disabled:opacity-60"
            >
              {busy ? 'Menyimpan...' : 'Simpan Admin'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-sm"
            >
              Batal
            </button>
            {error && <span className="text-xs text-[#d32f2f]">{error}</span>}
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-3">Admin</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {admins.map((a) => {
              const isSelf = a.id === user?.uid;
              return (
                <tr key={a.id}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5 font-medium text-[#111111]">
                      <ShieldCheck className="h-4 w-4 text-[#d32f2f]" />
                      {a.name}
                      {isSelf && <span className="text-xs text-zinc-400">(Anda)</span>}
                    </div>
                    <div className="text-xs text-zinc-500">{a.email}</div>
                  </td>
                  <td className="px-4 py-3">
                    {isOwner && !isSelf ? (
                      <select
                        value={a.role}
                        onChange={(e) => void changeRole(a, e.target.value as AdminRole)}
                        className="rounded border border-zinc-300 px-2 py-1 text-xs"
                      >
                        <option value="ADMIN">ADMIN</option>
                        <option value="FINANCE">FINANCE</option>
                        <option value="OWNER">OWNER</option>
                      </select>
                    ) : (
                      <span className="text-xs font-semibold text-zinc-700">
                        {ROLE_LABEL[a.role] ?? a.role}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        a.active ? 'bg-green-100 text-green-700' : 'bg-red-100 text-[#d32f2f]'
                      }`}
                    >
                      {a.active ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {isOwner && (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title="Edit nama admin"
                          onClick={() => void onEditName(a)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-700 hover:bg-zinc-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {!isSelf && (
                          <>
                            <button
                              type="button"
                              title={a.active ? 'Nonaktifkan admin' : 'Aktifkan admin'}
                              onClick={() => void toggleActive(a)}
                              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border ${
                                a.active
                                  ? 'border-amber-200 text-amber-700 hover:bg-amber-50'
                                  : 'border-green-200 text-green-700 hover:bg-green-50'
                              }`}
                            >
                              <Power className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Hapus admin"
                              onClick={() => void onDelete(a)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 text-[#d32f2f] hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
