import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, Compass } from 'lucide-react';

export const metadata: Metadata = {
  title: '404 Halaman Tidak Ditemukan',
};

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#111111] px-4 text-center text-white">
      <main id="main-content" tabIndex={-1} className="page-enter mx-auto max-w-md outline-none">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-red-500/30 bg-red-500/10 text-[#d32f2f]">
          <Compass className="h-7 w-7" />
        </div>
        <p className="text-xs font-bold uppercase tracking-widest text-red-400">Error 404</p>
        <h1 className="font-display mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
          Halaman Tidak Ditemukan
        </h1>
        <p className="mt-3 text-sm text-zinc-400">
          Alamat yang Anda tuju tidak tersedia di gastech.my.id. Kembali ke beranda untuk memesan
          kurir atau melacak pesanan Anda.
        </p>
        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#d32f2f] px-5 py-2.5 text-sm font-bold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#b71c1c] hover:shadow-lg hover:shadow-red-900/30"
          >
            <ArrowLeft className="h-4 w-4" /> Kembali ke Beranda
          </Link>
          <Link
            href="/gabung"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-zinc-700 px-5 py-2.5 text-sm font-semibold text-zinc-200 transition-all duration-200 hover:-translate-y-0.5 hover:border-zinc-500 hover:bg-zinc-900"
          >
            Daftar Mitra Kurir
          </Link>
        </div>
      </main>
    </div>
  );
}
