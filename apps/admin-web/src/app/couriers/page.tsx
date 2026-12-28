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
import { Download, Pencil, Plus, Power, Star, Trash2, X } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { createCourierAuthAccount, getFirebaseDb } from '@/lib/firebase';
import { normalizePhone, phoneToCourierEmail, rupiah, VEHICLE_LABEL } from '@/lib/geo';
import { getCourierPresence } from '@/lib/places';
import type { ServiceAreaDoc } from '@/lib/seed';

interface CourierDoc {
  id: string;
  name: string;
  phone: string;
  vehicleType: 'MOTOR' | 'CAR';
  vehicleName?: string;
  plate?: string;
  photoUrl?: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  isOnline: boolean;
  lastSeenAt?: { seconds: number } | null;
  balance: number;
  areaId?: string | null;
  areaName?: string | null;
}

interface CourierApplication {
  id: string;
  name: string;
  phone: string;
  vehicleType: 'MOTOR' | 'CAR';
  vehicleName: string;
  plate: string;
  areaName: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export default function CouriersPage() {
  const [couriers, setCouriers] = useState<CourierDoc[]>([]);
  const [areas, setAreas] = useState<ServiceAreaDoc[]>([]);
  const [applications, setApplications] = useState<CourierApplication[]>([]);
  const [ratingsMap, setRatingsMap] = useState<Record<string, { sum: number; count: number }>>({});
  const [activeAppId, setActiveAppId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingCourier, setEditingCourier] = useState<CourierDoc | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState('');
  const [editForm, setEditForm] = useState({
    name: '',
    phone: '',
    vehicleType: 'MOTOR' as 'MOTOR' | 'CAR',
    vehicleName: '',
    plate: '',
    areaId: '',
    status: 'ACTIVE' as 'ACTIVE' | 'SUSPENDED',
    isOnline: false,
    balance: '0',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    name: '',
    phone: '',
    password: '',
    vehicleType: 'MOTOR' as 'MOTOR' | 'CAR',
    vehicleName: '',
    plate: '',
    areaId: '',
  });

  useEffect(() => {
    const db = getFirebaseDb();
    const u1 = onSnapshot(query(collection(db, 'couriers'), orderBy('name')), (snap) =>
      setCouriers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CourierDoc, 'id'>) }))),
    );
    const u2 = onSnapshot(collection(db, 'serviceAreas'), (snap) =>
      setAreas(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ServiceAreaDoc, 'id'>) }))),
    );
    const u3 = onSnapshot(collection(db, 'courierApplications'), (snap) =>
      setApplications(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<CourierApplication, 'id'>) }))
          .filter((a) => a.status === 'PENDING'),
      ),
    );
    const u4 = onSnapshot(collection(db, 'orderRatings'), (snap) => {
      const acc: Record<string, { sum: number; count: number }> = {};
      snap.docs.forEach((d) => {
        const r = d.data();
        const cid = typeof r.courierId === 'string' ? r.courierId : '';
        const val = Number(r.rating ?? 0);
        if (!cid || val < 1 || val > 5) return;
        if (!acc[cid]) acc[cid] = { sum: 0, count: 0 };
        acc[cid].sum += val;
        acc[cid].count += 1;
      });
      setRatingsMap(acc);
    });
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, []);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const phone = normalizePhone(form.phone);
      const email = phoneToCourierEmail(phone);
      const uid = await createCourierAuthAccount(email, form.password);
      const area = areas.find((a) => a.id === form.areaId);
      const db = getFirebaseDb();
      await setDoc(doc(db, 'couriers', uid), {
        name: form.name.trim(),
        phone,
        email,
        vehicleType: form.vehicleType,
        vehicleName: form.vehicleName.trim() || '-',
        plate: form.plate.trim().toUpperCase() || '-',
        status: 'ACTIVE',
        isOnline: false,
        lastLat: null,
        lastLng: null,
        lastSeenAt: null,
        balance: 0,
        fcmToken: null,
        areaId: area?.id ?? null,
        areaName: area?.name ?? null,
        createdAt: serverTimestamp(),
      });
      if (activeAppId) {
        await updateDoc(doc(db, 'courierApplications', activeAppId), {
          status: 'APPROVED',
          updatedAt: serverTimestamp(),
        });
        setActiveAppId(null);
      }
      setForm({ name: '', phone: '', password: '', vehicleType: 'MOTOR', vehicleName: '', plate: '', areaId: '' });
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah kurir');
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(c: CourierDoc) {
    const status = c.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    await updateDoc(doc(getFirebaseDb(), 'couriers', c.id), {
      status,
      ...(status === 'SUSPENDED' ? { isOnline: false } : {}),
      updatedAt: serverTimestamp(),
    });
  }

  function startEdit(c: CourierDoc) {
    setEditError('');
    setEditingCourier(c);
    setEditForm({
      name: c.name ?? '',
      phone: c.phone ?? '',
      vehicleType: c.vehicleType ?? 'MOTOR',
      vehicleName: c.vehicleName ?? '',
      plate: c.plate ?? '',
      areaId: c.areaId ?? '',
      status: c.status ?? 'ACTIVE',
      isOnline: Boolean(c.isOnline),
      balance: String(Math.round(c.balance ?? 0)),
    });
  }

  async function onSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingCourier) return;
    setEditError('');
    setEditBusy(true);
    try {
      const phone = normalizePhone(editForm.phone);
      if (phone.length < 6) throw new Error('Nomor HP tidak valid.');
      const area = areas.find((a) => a.id === editForm.areaId);
      const parsedBalance = Math.round(Number(editForm.balance));
      if (!Number.isFinite(parsedBalance)) throw new Error('Saldo harus berupa angka bulat.');

      await updateDoc(doc(getFirebaseDb(), 'couriers', editingCourier.id), {
        name: editForm.name.trim(),
        phone,
        vehicleType: editForm.vehicleType,
        vehicleName: editForm.vehicleName.trim() || '-',
        plate: editForm.plate.trim().toUpperCase() || '-',
        areaId: area?.id ?? null,
        areaName: area?.name ?? null,
        status: editForm.status,
        isOnline: editForm.status === 'SUSPENDED' ? false : editForm.isOnline,
        balance: parsedBalance,
        updatedAt: serverTimestamp(),
      });
      setEditingCourier(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan kurir');
    } finally {
      setEditBusy(false);
    }
  }

  return (
    <AdminShell>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#111111]">Manajemen Kurir</h1>
          <p className="text-sm text-zinc-500">Daftar kurir motor dan mobil GasTech (realtime)</p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="https://github.com/abzrt/GasTech/releases/latest"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm font-semibold text-[#111111] hover:bg-zinc-50"
          >
            <Download className="h-4 w-4 text-[#d32f2f]" />
            APK Kurir
          </a>
          <button
            onClick={() => setShowForm((v) => !v)}
            className="flex items-center gap-2 rounded-lg bg-[#d32f2f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#b71c1c]"
          >
            <Plus className="h-4 w-4" />
            Tambah Kurir
          </button>
        </div>
      </div>

      {applications.length > 0 && (
        <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <h2 className="mb-2 text-sm font-bold text-amber-900">
            Pendaftar Kurir Baru ({applications.length}) — dari gastech.my.id/gabung
          </h2>
          <div className="space-y-2">
            {applications.map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-xs"
              >
                <div>
                  <strong className="text-[#111111]">{a.name}</strong> ({a.phone}) •{' '}
                  {VEHICLE_LABEL[a.vehicleType]} {a.vehicleName} ({a.plate}) • {a.areaName}
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const matchedArea = areas.find((ar) => ar.name === a.areaName);
                      setForm({
                        name: a.name,
                        phone: a.phone,
                        password: '',
                        vehicleType: a.vehicleType,
                        vehicleName: a.vehicleName,
                        plate: a.plate,
                        areaId: matchedArea?.id ?? '',
                      });
                      setActiveAppId(a.id);
                      setShowForm(true);
                    }}
                    className="rounded bg-green-600 px-2.5 py-1 font-semibold text-white hover:bg-green-700"
                  >
                    Terima &amp; Buat Akun
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void updateDoc(doc(getFirebaseDb(), 'courierApplications', a.id), {
                        status: 'REJECTED',
                        updatedAt: serverTimestamp(),
                      })
                    }
                    className="rounded border border-zinc-300 px-2.5 py-1 text-zinc-600 hover:bg-red-50 hover:text-[#d32f2f]"
                  >
                    Tolak
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={onCreate}
          className="mb-6 grid gap-3 rounded-xl border border-zinc-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-3"
        >
          <input
            placeholder="Nama kurir *"
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
          <input
            placeholder="No HP (contoh: 0812...) *"
            required
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
          <input
            type="password"
            placeholder="Password awal (min 6 karakter) *"
            required
            minLength={6}
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
          <select
            value={form.vehicleType}
            onChange={(e) => setForm({ ...form, vehicleType: e.target.value as 'MOTOR' | 'CAR' })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          >
            <option value="MOTOR">Motor</option>
            <option value="CAR">Mobil</option>
          </select>
          <input
            placeholder="Merk / tipe kendaraan"
            value={form.vehicleName}
            onChange={(e) => setForm({ ...form, vehicleName: e.target.value })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
          <input
            placeholder="Plat nomor (contoh: KU 1234 AB)"
            value={form.plate}
            onChange={(e) => setForm({ ...form, plate: e.target.value })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
          <select
            value={form.areaId}
            onChange={(e) => setForm({ ...form, areaId: e.target.value })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          >
            <option value="">-- Pilih Wilayah --</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2 sm:col-span-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#d32f2f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#b71c1c] disabled:opacity-60"
            >
              {busy ? 'Menyimpan...' : 'Simpan'}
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
              <th className="px-4 py-3">Kurir</th>
              <th className="px-4 py-3">Kendaraan</th>
              <th className="px-4 py-3">Wilayah</th>
              <th className="px-4 py-3">Online</th>
              <th className="px-4 py-3">Saldo</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {couriers.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-zinc-400">
                  Belum ada kurir terdaftar.
                </td>
              </tr>
            )}
            {couriers.map((c) => {
              const rStat = ratingsMap[c.id];
              const avgRating = rStat ? (rStat.sum / rStat.count).toFixed(1) : null;
              const hasPhoto =
                typeof c.photoUrl === 'string' &&
                (c.photoUrl.startsWith('http') || c.photoUrl.startsWith('data:image/'));
              return (
              <tr key={c.id}>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    {hasPhoto ? (
                      <img
                        src={c.photoUrl!}
                        alt={c.name}
                        className="h-9 w-9 shrink-0 rounded-full border border-zinc-200 object-cover"
                      />
                    ) : (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-xs font-bold text-[#d32f2f]">
                        {(c.name || 'K').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 font-medium text-[#111111]">
                        <span className="whitespace-nowrap">{c.name}</span>
                        {avgRating && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700">
                            <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />
                            {avgRating} ({rStat.count})
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-500">{c.phone}</div>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div>{VEHICLE_LABEL[c.vehicleType]}</div>
                  <div className="text-xs text-zinc-500">
                    {[c.vehicleName, c.plate].filter(Boolean).join(' • ') || '-'}
                  </div>
                </td>
                <td className="px-4 py-3 text-zinc-600">{c.areaName ?? '-'}</td>
                <td className="px-4 py-3">
                  {(() => {
                    const p = getCourierPresence(c);
                    return (
                      <span
                        className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${
                          p.state === 'LIVE'
                            ? 'bg-green-100 text-green-700'
                            : p.state === 'STALE'
                              ? 'bg-amber-100 text-amber-800'
                              : p.state === 'LOST'
                                ? 'bg-red-100 text-red-700'
                                : 'bg-zinc-100 text-zinc-500'
                        }`}
                      >
                        {p.state === 'LIVE'
                          ? 'Online'
                          : p.state === 'STALE'
                            ? 'Sinyal Lemah'
                            : p.state === 'LOST'
                              ? 'Terputus'
                              : 'Offline'}
                      </span>
                    );
                  })()}
                </td>
                <td className={`px-4 py-3 font-medium ${c.balance < 0 ? 'text-[#d32f2f]' : ''}`}>
                  {rupiah(c.balance ?? 0)}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      c.status === 'ACTIVE'
                        ? 'bg-zinc-900 text-white'
                        : 'bg-red-100 text-[#d32f2f]'
                    }`}
                  >
                    {c.status === 'ACTIVE' ? 'Aktif' : 'Nonaktif'}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      title="Edit kurir"
                      onClick={() => startEdit(c)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-700 hover:bg-zinc-100"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title={c.status === 'ACTIVE' ? 'Nonaktifkan kurir' : 'Aktifkan kurir'}
                      onClick={() => void toggleStatus(c)}
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border ${
                        c.status === 'ACTIVE'
                          ? 'border-amber-200 text-amber-700 hover:bg-amber-50'
                          : 'border-green-200 text-green-700 hover:bg-green-50'
                      }`}
                    >
                      <Power className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Hapus kurir"
                      onClick={async () => {
                        if (
                          !window.confirm(
                            `Hapus data kurir "${c.name}" (${c.phone})? Data tidak dapat dikembalikan.`,
                          )
                        ) {
                          return;
                        }
                        await deleteDoc(doc(getFirebaseDb(), 'couriers', c.id));
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 text-[#d32f2f] hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editingCourier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-[#111111]">Edit Data Kurir</h2>
                <p className="text-xs text-zinc-500">Perbarui profil, kendaraan, wilayah, status, atau saldo kurir.</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCourier(null)}
                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-[#111111]"
                aria-label="Tutup"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={onSaveEdit} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">Nama Kurir *</label>
                  <input
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">No HP / WA *</label>
                  <input
                    required
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">Kendaraan</label>
                  <select
                    value={editForm.vehicleType}
                    onChange={(e) =>
                      setEditForm({ ...editForm, vehicleType: e.target.value as 'MOTOR' | 'CAR' })
                    }
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                  >
                    <option value="MOTOR">Motor</option>
                    <option value="CAR">Mobil</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">Merk / Tipe</label>
                  <input
                    value={editForm.vehicleName}
                    onChange={(e) => setEditForm({ ...editForm, vehicleName: e.target.value })}
                    placeholder="Honda Beat / Avanza"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">Plat Nomor</label>
                  <input
                    value={editForm.plate}
                    onChange={(e) => setEditForm({ ...editForm, plate: e.target.value })}
                    placeholder="KU 1234 AB"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">Wilayah</label>
                  <select
                    value={editForm.areaId}
                    onChange={(e) => setEditForm({ ...editForm, areaId: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                  >
                    <option value="">-- Pilih Wilayah --</option>
                    {areas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">Saldo (Rp)</label>
                  <input
                    type="number"
                    step={1}
                    value={editForm.balance}
                    onChange={(e) => setEditForm({ ...editForm, balance: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">Status Akun</label>
                  <select
                    value={editForm.status}
                    onChange={(e) =>
                      setEditForm({ ...editForm, status: e.target.value as 'ACTIVE' | 'SUSPENDED' })
                    }
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                  >
                    <option value="ACTIVE">Aktif</option>
                    <option value="SUSPENDED">Nonaktif</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">Status Online</label>
                  <label className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-700">
                    <input
                      type="checkbox"
                      checked={editForm.status === 'SUSPENDED' ? false : editForm.isOnline}
                      disabled={editForm.status === 'SUSPENDED'}
                      onChange={(e) => setEditForm({ ...editForm, isOnline: e.target.checked })}
                      className="h-4 w-4 shrink-0 accent-[#d32f2f]"
                    />
                    <span className="truncate">Siap Terima Order</span>
                  </label>
                </div>
              </div>

              {editError && (
                <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-[#d32f2f]">
                  {editError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingCourier(null)}
                  className="rounded-lg border border-zinc-300 px-4 py-2 text-sm text-zinc-700 hover:bg-zinc-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editBusy}
                  className="rounded-lg bg-[#d32f2f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#b71c1c] disabled:opacity-60"
                >
                  {editBusy ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
