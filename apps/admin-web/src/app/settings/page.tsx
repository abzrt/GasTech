'use client';

import { FormEvent, useEffect, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { AdminShell } from '@/components/AdminShell';
import { getFirebaseDb } from '@/lib/firebase';
import { DEFAULT_SETTINGS, type AppSettings } from '@/lib/seed';

export default function SettingsPage() {
  const [data, setData] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const db = getFirebaseDb();
    return onSnapshot(doc(db, 'settings', 'app'), (snap) => {
      if (snap.exists()) setData({ ...DEFAULT_SETTINGS, ...(snap.data() as Partial<AppSettings>) });
    });
  }, []);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setSaved('');
    setError('');
    try {
      await setDoc(
        doc(getFirebaseDb(), 'settings', 'app'),
        { ...data, updatedAt: serverTimestamp() },
        { merge: true },
      );
      await setDoc(
        doc(getFirebaseDb(), 'settings', 'public'),
        { adminWhatsapp: data.adminWhatsapp ?? '', updatedAt: serverTimestamp() },
        { merge: true },
      );
      setSaved('Pengaturan tersimpan di Firestore.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan');
    }
  }

  return (
    <AdminShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-[#111111]">Pengaturan</h1>
        <p className="text-sm text-zinc-500">Hanya role OWNER yang dapat mengubah pengaturan ini.</p>
      </div>

      <form
        onSubmit={onSave}
        className="max-w-xl space-y-4 rounded-xl border border-zinc-200 bg-white p-6"
      >
        <NumberField
          label="Tarif Motor Dalam Kota (Rp)"
          value={data.tariffMotorCity}
          onChange={(v) => setData({ ...data, tariffMotorCity: v })}
        />
        <NumberField
          label="Tarif Motor Luar Kota (Rp)"
          value={data.tariffMotorOutside}
          onChange={(v) => setData({ ...data, tariffMotorOutside: v })}
        />
        <NumberField
          label="Komisi Platform (%)"
          value={data.commissionPercent}
          onChange={(v) => setData({ ...data, commissionPercent: v })}
        />
        <NumberField
          label="Batas Saldo Minus Kurir (Rp, contoh: -20000)"
          value={data.courierMinBalance}
          onChange={(v) => setData({ ...data, courierMinBalance: v })}
        />
        <NumberField
          label="Minimal Tarik Saldo (Rp)"
          value={data.withdrawalMin}
          onChange={(v) => setData({ ...data, withdrawalMin: v })}
        />
        <NumberField
          label="Timeout Tawaran Order ke Kurir (detik)"
          value={data.offerTimeoutSec}
          onChange={(v) => setData({ ...data, offerTimeoutSec: v })}
        />
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-700">
            Nomor WhatsApp Admin (628...)
          </label>
          <input
            value={data.adminWhatsapp}
            onChange={(e) => setData({ ...data, adminWhatsapp: e.target.value })}
            className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-700">URL Gambar QRIS</label>
          <input
            value={data.qrisImageUrl}
            onChange={(e) => setData({ ...data, qrisImageUrl: e.target.value })}
            placeholder="https://..."
            className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
        </div>

        {saved && <div className="rounded-lg bg-green-50 px-3 py-2 text-xs text-green-700">{saved}</div>}
        {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-[#d32f2f]">{error}</div>}

        <button
          type="submit"
          className="rounded-lg bg-[#d32f2f] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#b71c1c]"
        >
          Simpan Pengaturan
        </button>
      </form>
    </AdminShell>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-zinc-700">{label}</label>
      <input
        type="number"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
      />
    </div>
  );
}
