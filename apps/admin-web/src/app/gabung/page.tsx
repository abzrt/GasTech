'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Download } from 'lucide-react';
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

  useEffect(() => {
    fetch('https://api.github.com/repos/abzrt/GasTech/releases/latest')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!json) return;
        const asset = (json.assets ?? []).find((a: { name?: string }) =>
          (a.name ?? '').toLowerCase().endsWith('.apk'),
        );
        if (asset?.browser_download_url) setApkUrl(String(asset.browser_download_url));
      })
      .catch(() => {});
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const wa = normalizePhone(phone);
    if (wa.length < 9) return setError('Masukkan nomor HP/WhatsApp yang valid.');

    setBusy(true);
    try {
      const [{ getFirebaseDb, isFirebaseConfigured }, { addDoc, collection, serverTimestamp }] =
        await Promise.all([import('@/lib/firebase'), import('firebase/firestore')]);
      if (!isFirebaseConfigured) return;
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
      <main id="main-content" tabIndex={-1} className="page-enter mx-auto max-w-md outline-none">
        <Link
          href="/"
          className="group mb-4 inline-flex min-h-[44px] items-center gap-1.5 rounded-lg py-2 pr-3 text-xs font-medium text-zinc-300 underline-offset-4 transition-all duration-200 hover:text-white hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-x-1" />{' '}
          Kembali ke Beranda GasTech
        </Link>

        <div className="mb-6 text-center">
          <img
            src="/logo.jpg"
            alt="GasTech"
            width={56}
            height={56}
            className="mx-auto mb-3 h-14 w-14 rounded-xl object-cover shadow"
          />
          <h1 className="font-display text-2xl font-bold tracking-tight">
            Daftar Mitra Kurir Gas<span className="text-[#d32f2f]">Tech</span>
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Komisi ringan 10% • Pencairan saldo fleksibel •{' '}
            <span className="whitespace-nowrap">Kabupaten Nunukan</span>
          </p>
        </div>

        {done ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center text-white shadow-xl">
            <CheckCircle2 className="mx-auto mb-3 h-12 w-12 text-green-500" />
            <h2 className="text-lg font-bold">Pendaftaran Terkirim!</h2>
            <p className="mt-2 text-sm text-zinc-300">
              Terima kasih <strong>{name}</strong>. Admin GasTech akan menghubungi nomor WhatsApp
              Anda untuk verifikasi dan aktivasi akun APK Kurir.
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <a
                href={apkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-950 px-5 py-2.5 text-sm font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:border-zinc-500 hover:bg-zinc-800"
              >
                <Download className="h-4 w-4" />
                Unduh APK GasTech Kurir
              </a>
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#d32f2f] px-5 py-2.5 text-sm font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#b71c1c] hover:shadow-lg hover:shadow-red-900/30"
              >
                Kembali ke Beranda
              </Link>
            </div>
          </div>
        ) : (
          <form
            onSubmit={onSubmit}
            className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-white shadow-xl"
          >
            <div>
              <label htmlFor="gabung-name" className="mb-1 block text-xs font-medium text-zinc-300">
                Nama Lengkap *
              </label>
              <input
                id="gabung-name"
                name="name"
                aria-label="Nama Lengkap"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nama sesuai KTP"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#d32f2f] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="gabung-phone"
                className="mb-1 block text-xs font-medium text-zinc-300"
              >
                Nomor HP / WhatsApp Aktif *
              </label>
              <input
                id="gabung-phone"
                name="phone"
                aria-label="Nomor HP atau WhatsApp Aktif"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0812xxxxxxxx"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#d32f2f] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="gabung-vehicle"
                  className="mb-1 block text-xs font-medium text-zinc-300"
                >
                  Kendaraan *
                </label>
                <select
                  id="gabung-vehicle"
                  name="vehicleType"
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as 'MOTOR' | 'CAR')}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-[#d32f2f] focus:outline-none"
                >
                  <option value="MOTOR">Motor</option>
                  <option value="CAR">Mobil</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="gabung-area"
                  className="mb-1 block text-xs font-medium text-zinc-300"
                >
                  Wilayah *
                </label>
                <select
                  id="gabung-area"
                  name="areaName"
                  value={areaName}
                  onChange={(e) => setAreaName(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-[#d32f2f] focus:outline-none"
                >
                  <option value="Pulau Nunukan">Pulau Nunukan</option>
                  <option value="Pulau Sebatik">Pulau Sebatik</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="gabung-vehicle-name"
                className="mb-1 block text-xs font-medium text-zinc-300"
              >
                Merk / Tipe Kendaraan *
              </label>
              <input
                id="gabung-vehicle-name"
                name="vehicleName"
                aria-label="Merk atau Tipe Kendaraan"
                required
                value={vehicleName}
                onChange={(e) => setVehicleName(e.target.value)}
                placeholder="Contoh: Honda Beat / Toyota Avanza"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#d32f2f] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="gabung-plate"
                className="mb-1 block text-xs font-medium text-zinc-300"
              >
                Plat Nomor *
              </label>
              <input
                id="gabung-plate"
                name="plate"
                aria-label="Plat Nomor"
                required
                value={plate}
                onChange={(e) => setPlate(e.target.value)}
                placeholder="Contoh: KU 1234 AB"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#d32f2f] focus:outline-none"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] w-full rounded-xl bg-[#d32f2f] py-2.5 text-sm font-bold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#b71c1c] hover:shadow-lg hover:shadow-red-900/30 disabled:opacity-60"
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
            rel="noopener noreferrer"
            className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm font-bold text-zinc-100 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#d32f2f] hover:bg-zinc-800 hover:text-white"
          >
            <Download className="h-4 w-4 text-[#d32f2f]" />
            Unduh APK GasTech Kurir
          </a>
        </div>
      </main>
    </div>
  );
}
