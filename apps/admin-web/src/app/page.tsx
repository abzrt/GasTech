'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { doc, getDoc } from 'firebase/firestore';
import {
  Bike,
  Car,
  Package,
  ShoppingBag,
  Search,
  ShieldCheck,
  QrCode,
  Banknote,
  MapPin,
  MessageCircle,
  GraduationCap,
} from 'lucide-react';
import { getFirebaseDb, isFirebaseConfigured } from '@/lib/firebase';
import { normalizePhone } from '@/lib/geo';

export default function LandingPage() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [logoClicks, setLogoClicks] = useState(0);
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [adminWa, setAdminWa] = useState('');
  const [quickService, setQuickService] = useState('Ojek Motor');

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    getDoc(doc(getFirebaseDb(), 'settings', 'public'))
      .then((snap) => {
        if (snap.exists() && snap.data().adminWhatsapp) {
          setAdminWa(normalizePhone(String(snap.data().adminWhatsapp)));
        }
      })
      .catch(() => {});
  }, []);

  function onLogoClick() {
    const next = logoClicks + 1;
    if (next >= 5) {
      setShowAdminLogin(true);
      setLogoClicks(0);
    } else {
      setLogoClicks(next);
    }
  }

  function onTrack(e: FormEvent) {
    e.preventDefault();
    const clean = code.trim().toUpperCase();
    if (clean) router.push(`/track?code=${encodeURIComponent(clean)}`);
    else router.push('/track');
  }

  return (
    <div className="min-h-screen bg-[#111111] text-white">
      {/* Header */}
      <header className="border-b border-zinc-800/80">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4">
          <button
            type="button"
            onClick={onLogoClick}
            className="flex select-none items-center gap-2.5 text-left"
          >
            <img src="/logo.jpg" alt="GasTech" className="h-9 w-9 rounded-lg object-cover" />
            <span className="text-xl font-extrabold tracking-tight">
              Gas<span className="text-[#d32f2f]">Tech</span>
            </span>
          </button>
          <div className="flex items-center gap-3">
            {showAdminLogin && (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#d32f2f]" /> Login Admin
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto max-w-5xl px-4 pb-14 pt-12 text-center sm:pt-16">
        <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-red-500/30 bg-red-500/10 px-3.5 py-1 text-xs font-semibold text-red-400">
          <MapPin className="h-3.5 w-3.5" /> Kurir Online Kabupaten Nunukan
        </div>
        <h1 className="mx-auto max-w-2xl text-3xl font-extrabold leading-tight sm:text-5xl">
          Antar Penumpang, Barang &amp; Jastip{' '}
          <span className="text-[#d32f2f]">Cukup Chat WA</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm text-zinc-400 sm:text-base">
          Tanpa perlu instal aplikasi. Tarif flat transparan, kurir lokal terverifikasi, dan status
          pesanan bisa dilacak langsung secara realtime di <strong>gastech.my.id</strong>.
        </p>

        {/* Kotak Lacak Pesanan */}
        <form
          onSubmit={onTrack}
          className="mx-auto mt-8 flex max-w-md flex-col gap-2 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Masukkan kode order (contoh: GT-4821)"
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 py-3 pl-9 pr-3 text-sm text-white outline-none focus:border-[#d32f2f]"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-[#d32f2f] px-5 py-3 text-sm font-bold text-white hover:bg-[#b71c1c]"
          >
            Lacak Pesanan
          </button>
        </form>

        {/* Pesan Cepat via WhatsApp (otomatis tampil bila nomor WA admin sudah diisi di Pengaturan) */}
        {adminWa && (
          <div className="mx-auto mt-6 flex max-w-md flex-wrap items-center justify-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/90 p-3">
            <select
              value={quickService}
              onChange={(e) => setQuickService(e.target.value)}
              className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-white"
            >
              <option value="Ojek Motor">🛵 Ojek Motor</option>
              <option value="Antar Mobil">🚗 Antar Mobil</option>
              <option value="Kirim Barang">📦 Kirim Barang</option>
              <option value="Jastip / Titip Beli">🍔 Jastip / Titip Beli</option>
              <option value="Carteran / Antar Jemput Anak Sekolah">🎒 Carteran / Antar Jemput Sekolah</option>
            </select>
            <a
              href={`https://wa.me/${adminWa}?text=${encodeURIComponent(
                `Halo Admin GasTech, saya mau pesan *${quickService}* di Nunukan.\n• Alamat Jemput:\n• Alamat Tujuan:\n• Catatan:`,
              )}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-green-600 px-4 py-2 text-xs font-bold text-white hover:bg-green-700"
            >
              <MessageCircle className="h-4 w-4" /> Pesan via WhatsApp
            </a>
          </div>
        )}
      </section>

      {/* Layanan */}
      <section className="border-t border-zinc-800/80 bg-zinc-950/60 py-12">
        <div className="mx-auto max-w-5xl px-4">
          <h2 className="mb-6 text-center text-xl font-bold">5 Layanan Utama GasTech</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <ServiceCard
              icon={<Bike className="h-6 w-6 text-[#d32f2f]" />}
              title="Ojek Motor"
              desc="Antar penumpang cepat & aman ke seluruh penjuru Pulau Nunukan."
            />
            <ServiceCard
              icon={<Car className="h-6 w-6 text-[#d32f2f]" />}
              title="Antar Mobil"
              desc="Nyaman untuk keluarga atau rombongan dengan tarif sesuai kesepakatan."
            />
            <ServiceCard
              icon={<GraduationCap className="h-6 w-6 text-[#d32f2f]" />}
              title="Carteran Anak Sekolah"
              desc="Antar jemput anak sekolah harian atau langganan bulanan, aman & tepat waktu."
            />
            <ServiceCard
              icon={<Package className="h-6 w-6 text-[#d32f2f]" />}
              title="Kirim Barang"
              desc="Kirim paket, dokumen, dan barang langsung sampai tujuan."
            />
            <ServiceCard
              icon={<ShoppingBag className="h-6 w-6 text-[#d32f2f]" />}
              title="Jastip / Titip Beli"
              desc="Pesan makanan, minuman, atau belanja harian tanpa keluar rumah."
            />
          </div>
        </div>
      </section>

      {/* Tarif & Pembayaran */}
      <section className="mx-auto max-w-5xl px-4 py-12">
        <h2 className="mb-6 text-center text-xl font-bold">Tarif Jelas &amp; Pembayaran Mudah</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center">
            <div className="text-xs font-semibold uppercase text-zinc-400">
              Motor Dalam Kota Nunukan
            </div>
            <div className="mt-2 text-3xl font-extrabold text-[#d32f2f]">Rp10.000</div>
            <p className="mt-1 text-xs text-zinc-400">Ojek • Kirim Barang • Jastip</p>
          </div>
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center">
            <div className="text-xs font-semibold uppercase text-zinc-400">Motor Luar Kota</div>
            <div className="mt-2 text-3xl font-extrabold text-white">Rp15.000</div>
            <p className="mt-1 text-xs text-zinc-400">Flat &amp; transparan dalam wilayah</p>
          </div>
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center">
            <div className="text-xs font-semibold uppercase text-zinc-400">
              Antar Mobil &amp; Carteran Sekolah
            </div>
            <div className="mt-2 text-2xl font-extrabold text-white">Sesuai Kesepakatan</div>
            <p className="mt-1 text-xs text-zinc-400">Harian, mingguan, atau langganan bulanan</p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-6 text-xs text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <QrCode className="h-4 w-4 text-[#d32f2f]" /> Bayar via QRIS (Awal / di Tujuan)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Banknote className="h-4 w-4 text-green-500" /> Bayar Cash / COD di Tujuan
          </span>
        </div>
      </section>

      <footer className="border-t border-zinc-800/80 py-6 text-center text-xs text-zinc-500">
        <div className="mb-2">
          <Link href="/gabung" className="font-semibold text-zinc-300 underline hover:text-white">
            Ingin penghasilan tambahan? Daftar Jadi Mitra Kurir GasTech →
          </Link>
        </div>
        © {new Date().getFullYear()} GasTech — Kabupaten Nunukan • gastech.my.id
      </footer>
    </div>
  );
}

function ServiceCard({
  icon,
  title,
  desc,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/90 p-5">
      <div className="mb-3">{icon}</div>
      <div className="font-bold text-white">{title}</div>
      <p className="mt-1 text-xs text-zinc-400">{desc}</p>
    </div>
  );
}
