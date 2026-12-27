'use client';

import { FormEvent, useEffect, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { AdminShell } from '@/components/AdminShell';
import { getFirebaseAuth, getFirebaseDb } from '@/lib/firebase';
import { DEFAULT_SETTINGS, type AppSettings } from '@/lib/seed';

export default function SettingsPage() {
  const [data, setData] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const [waStatus, setWaStatus] = useState('');
  const [waBusy, setWaBusy] = useState(false);

  async function checkFonnteStatus() {
    const base = (data.waGatewayUrl ?? '').trim().replace(/\/+$/, '');
    if (!base) {
      setWaStatus('Isi URL WA Gateway (Vercel) terlebih dahulu lalu klik Simpan.');
      return;
    }
    setWaBusy(true);
    setWaStatus('');
    try {
      const idToken = await getFirebaseAuth().currentUser?.getIdToken();
      const res = await fetch(`${base}/api/wa-send`, {
        headers: { Authorization: `Bearer ${idToken ?? ''}` },
      });
      const json = (await res.json()) as {
        connected?: boolean;
        configured?: boolean;
        device?: string;
        name?: string;
        quota?: string | number;
        reason?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      if (!json.configured) {
        setWaStatus(`⚠️ ${json.reason || 'Token WA Gateway belum diset di Vercel.'}`);
      } else if (json.connected) {
        setWaStatus(
          `✅ WA Gateway Terhubung (${json.name || json.device || 'Aktif'}${json.quota != null ? ` • ${json.quota}` : ''})`,
        );
      } else {
        setWaStatus('⚠️ WA Gateway belum terhubung. Periksa konfigurasi di Meta Developer / Vercel.');
      }
    } catch (err) {
      setWaStatus(`❌ Gagal cek koneksi: ${err instanceof Error ? err.message : 'Error'}`);
    } finally {
      setWaBusy(false);
    }
  }

  async function sendTestWa() {
    const base = (data.waGatewayUrl ?? '').trim().replace(/\/+$/, '');
    const target = (data.adminWhatsapp ?? '').trim();
    if (!base || !target) {
      setWaStatus('Isi URL WA Gateway dan Nomor WhatsApp Admin terlebih dahulu.');
      return;
    }
    setWaBusy(true);
    setWaStatus('');
    try {
      const idToken = await getFirebaseAuth().currentUser?.getIdToken();
      const res = await fetch(`${base}/api/wa-send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken ?? ''}`,
        },
        body: JSON.stringify({
          to: target,
          message:
            '✅ Tes koneksi *GasTech WA Gateway (Meta Cloud API)* berhasil! Notifikasi & bot otomatis siap digunakan.',
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setWaStatus(`✅ Pesan tes berhasil dikirim ke ${target}!`);
    } catch (err) {
      setWaStatus(`❌ Gagal kirim tes: ${err instanceof Error ? err.message : 'Error'}`);
    } finally {
      setWaBusy(false);
    }
  }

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
          label="Batas Saldo Minus Kurir (Rp, contoh: -20.000)"
          value={data.courierMinBalance}
          allowNegative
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
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 space-y-2.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-800">
              URL WA Gateway — Meta Cloud API (Vercel)
            </label>
            <input
              value={data.waGatewayUrl ?? ''}
              onChange={(e) => setData({ ...data, waGatewayUrl: e.target.value })}
              placeholder="https://gastech-wa-webhook.vercel.app"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
            <p className="mt-1 text-[11px] text-zinc-500">
              Dipakai untuk bot order, nota + QRIS otomatis, dan kirim pesan via WhatsApp Cloud API (Meta).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={waBusy}
              onClick={() => void checkFonnteStatus()}
              className="cursor-pointer rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#111111] hover:bg-zinc-100 disabled:opacity-60"
            >
              {waBusy ? 'Memeriksa...' : 'Cek Koneksi WA Gateway'}
            </button>
            <button
              type="button"
              disabled={waBusy}
              onClick={() => void sendTestWa()}
              className="cursor-pointer rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-60"
            >
              Tes Kirim WA ke Admin
            </button>
          </div>
          {waStatus && <div className="text-xs font-medium text-zinc-700">{waStatus}</div>}
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-700">URL Gambar QRIS</label>
          <input
            value={data.qrisImageUrl}
            onChange={(e) => setData({ ...data, qrisImageUrl: e.target.value })}
            placeholder="https://gastech.my.id/qris-admin.jpg"
            className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
          <div className="mt-2 flex items-center gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
            <img
              src={data.qrisImageUrl || '/qris-admin.jpg'}
              alt="QRIS Admin GasTech"
              className="h-24 w-auto rounded-md border border-zinc-200 bg-white object-contain"
            />
            <div className="text-xs text-zinc-600">
              <div className="font-semibold text-[#111111]">QRIS GasTech Kurir Nunukan</div>
              <p className="mt-0.5">
                Digunakan untuk setor/top-up komisi kurir dan sebagai QRIS cadangan bila QRIS
                pribadi kurir bermasalah.
              </p>
            </div>
          </div>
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

function formatIdNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Math.trunc(n).toLocaleString('id-ID');
}

function NumberField({
  label,
  value,
  allowNegative = false,
  onChange,
}: {
  label: string;
  value: number;
  allowNegative?: boolean;
  onChange: (v: number) => void;
}) {
  const [text, setText] = useState(() => formatIdNumber(value));

  useEffect(() => {
    const parsed = Number(text.replace(/\./g, ''));
    if (text === '-' && allowNegative) return;
    if (Number.isNaN(parsed) || parsed !== value) {
      setText(formatIdNumber(value));
    }
  }, [value, allowNegative, text]);

  function handleChange(raw: string) {
    const isNeg = allowNegative && raw.trim().startsWith('-');
    const digits = raw.replace(/[^0-9]/g, '');
    if (!digits) {
      setText(isNeg ? '-' : '');
      onChange(0);
      return;
    }
    const num = Number(digits) * (isNeg ? -1 : 1);
    setText(formatIdNumber(num));
    onChange(num);
  }

  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-zinc-700">{label}</label>
      <input
        type="text"
        inputMode="numeric"
        value={text}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={() => setText(formatIdNumber(value))}
        className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm tabular-nums"
      />
    </div>
  );
}
