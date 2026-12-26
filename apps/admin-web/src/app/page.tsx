'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Bike,
  Car,
  ChevronDown,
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
import { normalizePhone } from '@/lib/geo';

const QUICK_SERVICES = [
  { value: 'Ojek Motor', label: 'Ojek Motor', Icon: Bike },
  { value: 'Antar Jemput (Mobil)', label: 'Antar Jemput (Mobil)', Icon: Car },
  { value: 'Kirim Barang', label: 'Kirim Barang', Icon: Package },
  { value: 'Jastip / Titip Beli', label: 'Jastip / Titip Beli', Icon: ShoppingBag },
  {
    value: 'Carteran / Antar Jemput Anak Sekolah',
    label: 'Carteran / Antar Jemput Sekolah',
    Icon: GraduationCap,
  },
] as const;

export default function LandingPage() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [logoClicks, setLogoClicks] = useState(0);
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [adminWa, setAdminWa] = useState('');
  const [quickService, setQuickService] = useState<string>(QUICK_SERVICES[0].value);
  const [serviceMenuOpen, setServiceMenuOpen] = useState(false);
  const serviceMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (serviceMenuRef.current && !serviceMenuRef.current.contains(e.target as Node)) {
        setServiceMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [{ getFirebaseDb, isFirebaseConfigured }, { doc, getDoc }] = await Promise.all([
          import('@/lib/firebase'),
          import('firebase/firestore'),
        ]);
        if (cancelled || !isFirebaseConfigured) return;
        const snap = await getDoc(doc(getFirebaseDb(), 'settings', 'public'));
        if (!cancelled && snap.exists() && snap.data().adminWhatsapp) {
          setAdminWa(normalizePhone(String(snap.data().adminWhatsapp)));
        }
      } catch {
        // Abaikan jika gagal memuat pengaturan publik
      }
    })();
    return () => {
      cancelled = true;
    };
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
            className="group flex min-h-[44px] select-none items-center gap-2.5 text-left transition-transform duration-200 hover:translate-x-0.5"
          >
            <img
              src="/logo.jpg"
              alt="GasTech"
              width={36}
              height={36}
              className="h-9 w-9 rounded-lg object-cover transition-transform duration-200 group-hover:scale-105 group-hover:-rotate-3"
            />
            <span className="font-display text-xl font-bold tracking-tight transition-colors duration-200 group-hover:text-zinc-200">
              Gas<span className="text-[#d32f2f]">Tech</span>
            </span>
          </button>
          <nav aria-label="Navigasi utama" className="flex items-center gap-2.5">
            <Link
              href="/gabung"
              className="inline-flex min-h-[40px] items-center rounded-lg border border-zinc-700 bg-zinc-900/80 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#d32f2f] hover:bg-zinc-800 hover:text-white"
            >
              Daftar Kurir
            </Link>
            {showAdminLogin && (
              <Link
                href="/login"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-2 text-xs font-semibold text-zinc-200 transition-all duration-200 hover:-translate-y-0.5 hover:bg-zinc-800"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#d32f2f]" /> Login Admin
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="page-enter outline-none">
      {/* Hero */}
      <section className="mx-auto max-w-5xl px-4 pb-14 pt-12 text-center sm:pt-16">
        <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-red-500/30 bg-red-500/10 px-3.5 py-1 text-xs font-semibold text-red-400">
          <MapPin className="h-3.5 w-3.5" /> Kurir Online Kabupaten Nunukan
        </div>
        <h1 className="font-display mx-auto max-w-2xl text-3xl font-bold leading-tight tracking-tight sm:text-5xl">
          Antar Penumpang, Barang &amp; Jastip{' '}
          <span className="whitespace-nowrap text-[#d32f2f]">Cukup Chat WA</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm text-zinc-300 sm:text-base">
          Tanpa perlu instal aplikasi. Tarif flat transparan, kurir lokal terverifikasi, dan status
          pesanan bisa dilacak langsung secara realtime di <strong>gastech.my.id</strong>.
        </p>

        {/* Pesan Cepat via WhatsApp — CTA Utama sesuai headline "Cukup Chat WA" */}
        <div className="mx-auto mt-8 flex min-h-[64px] max-w-xl flex-col items-stretch justify-center gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/90 p-3 sm:flex-row sm:items-center">
          <div ref={serviceMenuRef} className="relative flex-1 text-left">
            {(() => {
              const activeSvc =
                QUICK_SERVICES.find((s) => s.value === quickService) ?? QUICK_SERVICES[0];
              const ActiveIcon = activeSvc.Icon;
              return (
                <>
                  <button
                    type="button"
                    aria-label="Pilih layanan pesan WhatsApp"
                    aria-expanded={serviceMenuOpen}
                    aria-haspopup="listbox"
                    onClick={() => setServiceMenuOpen((v) => !v)}
                    className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-white outline-none transition-colors ${
                      serviceMenuOpen ? 'border-[#d32f2f]' : 'border-zinc-700 hover:border-zinc-600'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <ActiveIcon className="h-4 w-4 shrink-0 text-[#d32f2f]" />
                      <span className="truncate">{activeSvc.label}</span>
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-150 ${
                        serviceMenuOpen ? 'rotate-180 text-white' : ''
                      }`}
                    />
                  </button>

                  {serviceMenuOpen && (
                    <ul
                      role="listbox"
                      aria-label="Daftar layanan GasTech"
                      className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950 py-1 shadow-2xl shadow-black/70"
                    >
                      {QUICK_SERVICES.map((svc) => {
                        const ItemIcon = svc.Icon;
                        const selected = svc.value === quickService;
                        return (
                          <li key={svc.value} role="option" aria-selected={selected}>
                            <button
                              type="button"
                              onClick={() => {
                                setQuickService(svc.value);
                                setServiceMenuOpen(false);
                              }}
                              className={`flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-semibold transition-colors ${
                                selected
                                  ? 'bg-[#d32f2f]/20 text-white'
                                  : 'text-zinc-200 hover:bg-zinc-800/90 hover:text-white'
                              }`}
                            >
                              <ItemIcon className="h-4 w-4 shrink-0 text-[#d32f2f]" />
                              <span className="truncate">{svc.label}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </>
              );
            })()}
          </div>
          {adminWa ? (
            <a
              href={`https://wa.me/${adminWa}?text=${encodeURIComponent(
                `Halo Admin GasTech, saya mau pesan *${quickService}* di Nunukan.\n• Alamat Jemput:\n• Alamat Tujuan:\n• Catatan:`,
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#15803d] px-5 py-2.5 text-xs font-bold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#166534] hover:shadow-lg hover:shadow-green-900/30"
            >
              <MessageCircle className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />
              Pesan via WhatsApp
            </a>
          ) : (
            <span
              aria-live="polite"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#15803d]/85 px-5 py-2.5 text-xs font-bold text-white"
            >
              <MessageCircle className="h-4 w-4" /> Pesan via WhatsApp
            </span>
          )}
        </div>

        {/* Kotak Lacak Pesanan */}
        <form
          onSubmit={onTrack}
          className="mx-auto mt-3.5 flex max-w-xl flex-col gap-2.5 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              aria-label="Masukkan kode order pesanan"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Kode order (contoh: GT-4821)"
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 py-3 pl-10 pr-3.5 text-sm text-white placeholder:text-zinc-400 outline-none transition-colors focus:border-[#d32f2f]"
            />
          </div>
          <button
            type="submit"
            className="group inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-zinc-700 bg-zinc-900 px-5 py-3 text-sm font-bold text-white transition-all duration-200 hover:-translate-y-0.5 hover:border-[#d32f2f] hover:bg-[#d32f2f]"
          >
            Lacak Pesanan
            <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
          </button>
        </form>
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
              title="Antar Jemput (Mobil)"
              desc="Nyaman untuk keluarga atau rombongan dengan tarif sesuai kesepakatan."
            />
            <ServiceCard
              icon={<GraduationCap className="h-6 w-6 text-[#d32f2f]" />}
              title="Carteran Sekolah"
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
        <div className="mx-auto grid max-w-3xl gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center">
            <div className="text-xs font-semibold uppercase text-zinc-400">Tarif Motor</div>
            <div className="mt-2 text-3xl font-extrabold text-[#d32f2f]">Mulai dari 10 Ribuan</div>
            <p className="mt-1 text-xs text-zinc-400">Ojek • Kirim Barang • Jastip</p>
          </div>
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center">
            <div className="text-xs font-semibold uppercase text-zinc-400">
              Antar Jemput (Mobil) &amp; Carteran Sekolah
            </div>
            <div className="mt-2 text-2xl font-extrabold text-white">Sesuai Kesepakatan</div>
            <p className="mt-1 text-xs text-zinc-400">Harian, mingguan, atau langganan bulanan</p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-6 text-xs text-zinc-300">
          <span className="inline-flex items-center gap-1.5">
            <QrCode className="h-4 w-4 text-[#d32f2f]" /> Bayar via QRIS (Awal / di Tujuan)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Banknote className="h-4 w-4 text-green-500" /> Bayar Cash / COD di Tujuan
          </span>
        </div>
      </section>
      </main>

      <footer className="border-t border-zinc-800/80 px-6 py-6 text-center text-xs text-zinc-300">
        © {new Date().getFullYear()} GasTech • Kabupaten Nunukan • gastech.my.id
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
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/90 p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-zinc-700">
      <div className="mb-3">{icon}</div>
      <div className="font-bold text-white">{title}</div>
      <p className="mt-1 text-xs leading-relaxed text-zinc-300">{desc}</p>
    </div>
  );
}
