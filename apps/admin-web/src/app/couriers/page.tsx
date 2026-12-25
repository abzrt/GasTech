'use client';

import { FormEvent, useEffect, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Download, Plus } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { createCourierAuthAccount, getFirebaseDb } from '@/lib/firebase';
import { normalizePhone, phoneToCourierEmail, rupiah, VEHICLE_LABEL } from '@/lib/geo';
import type { ServiceAreaDoc } from '@/lib/seed';

interface CourierDoc {
  id: string;
  name: string;
  phone: string;
  vehicleType: 'MOTOR' | 'CAR';
  vehicleName?: string;
  plate?: string;
  status: 'ACTIVE' | 'SUSPENDED';
  isOnline: boolean;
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
  const [activeAppId, setActiveAppId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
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
    return () => {
      u1();
      u2();
      u3();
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
    });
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
            {couriers.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3">
                  <div className="font-medium text-[#111111]">{c.name}</div>
                  <div className="text-xs text-zinc-500">{c.phone}</div>
                </td>
                <td className="px-4 py-3">
                  <div>{VEHICLE_LABEL[c.vehicleType]}</div>
                  <div className="text-xs text-zinc-500">
                    {[c.vehicleName, c.plate].filter(Boolean).join(' • ') || '-'}
                  </div>
                </td>
                <td className="px-4 py-3 text-zinc-600">{c.areaName ?? '-'}</td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                      c.isOnline ? 'bg-green-100 text-green-700' : 'bg-zinc-100 text-zinc-500'
                    }`}
                  >
                    {c.isOnline ? 'Online' : 'Offline'}
                  </span>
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
                  <button
                    onClick={() => void toggleStatus(c)}
                    className="rounded border border-zinc-300 px-2.5 py-1 text-xs hover:bg-zinc-50"
                  >
                    {c.status === 'ACTIVE' ? 'Nonaktifkan' : 'Aktifkan'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
