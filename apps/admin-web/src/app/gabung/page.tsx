'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { ArrowLeft, CheckCircle2, Download } from 'lucide-react';
import { getFirebaseDb, isFirebaseConfigured } from '@/lib/firebase';
import { normalizePhone } from '@/lib/geo';

export default function GabungPage() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [vehicleType, setVehicleType] = useState<'MOTOR' | 'CAR'>('MOTOR');
  const [vehicleName, setVehicleName] = useState('');
  const [plate, setPlate] = useState('');
  const [areaName, setAreaName] = useState('Pulau Nunukan');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [apkUrl, setApkUrl] = useState('https://github.com/abzrt/GasTech/releases/latest');
  const [apkVer, setApkVer] = useState('');

  useEffect(() => {
    fetch('https://api.github.com/repos/abzrt/GasTech/releases/latest')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!json) return;
        if (json.tag_name) setApkVer(String(json.tag_name));
        const asset = (json.assets ?? []).find((a: { name?: string }) =>
          (a.name ?? '').toLowerCase().endsWith('.apk'),
        );
        if (asset?.browser_download_url) setApkUrl(String(asset.browser_download_url));
      })
      .catch(() => {});
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isFirebaseConfigured) return;
    setError('');
    const wa = normalizePhone(phone);
    if (wa.length < 9) return setError('Masukkan nomor HP/WhatsApp yang valid.');

    setBusy(true);
    try {
      await addDoc(collection(getFirebaseDb(), 'courierApplications'), {
        name: name.trim(),
        phone: wa,
        vehicleType,
        vehicleName: vehicleName.trim(),
        plate: plate.trim().toUpperCase(),
        areaName,
        status: 'PENDING',
        createdAt: serverTimestamp(),
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim pendaftaran');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#111111] px-4 py-8 text-white">
      <div className="mx-auto max-w-md">
        <Link
          href="/"
          className="mb-4 inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke Beranda GasTech
        </Link>

        <div className="mb-6 text-center">
          <img
            src="/logo.jpg"
            alt="GasTech"
            className="mx-auto mb-3 h-14 w-14 rounded-xl object-cover shadow"
          />
          <h1 className="text-2xl font-bold">
            Daftar Mitra Kurir Gas<span className="text-[#d32f2f]">Tech</span>
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Komisi ringan 2% • Pencairan saldo fleksibel • Kabupaten Nunukan
          </p>
        </div>

        {done ? (
          <div className="rounded-2xl bg-white p-6 text-center text-[#111111] shadow-xl">
            <CheckCircle2 className="mx-auto mb-3 h-12 w-12 text-green-600" />
            <h2 className="text-lg font-bold">Pendaftaran Terkirim!</h2>
            <p className="mt-2 text-sm text-zinc-600">
              Terima kasih <strong>{name}</strong>. Admin GasTech akan menghubungi nomor WhatsApp
              Anda untuk verifikasi dan aktivasi akun APK Kurir.
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <a
                href={apkUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#111111] px-5 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800"
              >
                <Download className="h-4 w-4" />
                Unduh APK GasTech Kurir {apkVer}
              </a>
              <Link
                href="/"
                className="inline-block rounded-lg bg-[#d32f2f] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#b71c1c]"
              >
                Kembali ke Beranda
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4 rounded-2xl bg-white p-6 text-[#111111]">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">Nama Lengkap *</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nama sesuai KTP"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">
                Nomor HP / WhatsApp Aktif *
              </label>
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0812xxxxxxxx"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">Kendaraan *</label>
                <select
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as 'MOTOR' | 'CAR')}
                  className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                >
                  <option value="MOTOR">Motor</option>
                  <option value="CAR">Mobil</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">Wilayah *</label>
                <select
                  value={areaName}
                  onChange={(e) => setAreaName(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                >
                  <option value="Pulau Nunukan">Pulau Nunukan</option>
                  <option value="Pulau Sebatik">Pulau Sebatik</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">
                Merk / Tipe Kendaraan *
              </label>
              <input
                required
                value={vehicleName}
                onChange={(e) => setVehicleName(e.target.value)}
                placeholder="Contoh: Honda Beat / Toyota Avanza"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">Plat Nomor *</label>
              <input
                required
                value={plate}
                onChange={(e) => setPlate(e.target.value)}
                placeholder="Contoh: KU 1234 AB"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>

            {error && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-[#d32f2f]">{error}</div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-[#d32f2f] py-2.5 text-sm font-bold text-white hover:bg-[#b71c1c] disabled:opacity-60"
            >
              {busy ? 'Mengirim...' : 'Kirim Pendaftaran Kurir'}
            </button>
          </form>
        )}

        {/* Kartu Unduh APK Kurir Android */}
        <div className="mt-5 rounded-2xl border border-zinc-800 bg-zinc-900 p-5 text-center">
          <div className="text-sm font-bold text-white">Sudah Terdaftar sebagai Kurir?</div>
          <p className="mt-1 text-xs text-zinc-400">
            Unduh langsung aplikasi Android GasTech Kurir versi terbaru di bawah ini.
          </p>
          <a
            href={apkUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#d32f2f] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#b71c1c]"
          >
            <Download className="h-4 w-4" />
            Unduh APK GasTech Kurir {apkVer}
          </a>
        </div>
      </div>
    </div>
  );
}
