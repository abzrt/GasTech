'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import {
  LayoutDashboard,
  Bike,
  MapPin,
  Settings,
  LogOut,
  Calculator,
  ClipboardList,
  Wallet,
  Banknote,
  Users,
  ShieldCheck,
  Navigation,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';

const NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/orders', label: 'Order WA', icon: ClipboardList },
  { href: '/tracker', label: 'Live Tracker', icon: Navigation },
  { href: '/payments', label: 'Pembayaran', icon: Wallet },
  { href: '/finance', label: 'Keuangan Kurir', icon: Banknote },
  { href: '/couriers', label: 'Kurir', icon: Bike },
  { href: '/customers', label: 'Pelanggan WA', icon: Users },
  { href: '/areas', label: 'Wilayah & Zona', icon: MapPin },
  { href: '/tariff', label: 'Cek Tarif', icon: Calculator },
  { href: '/admins', label: 'Admin', icon: ShieldCheck },
  { href: '/settings', label: 'Pengaturan', icon: Settings },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f4f5] text-sm text-zinc-500">
        Memuat panel GasTech...
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#f4f4f5]">
      <aside className="flex w-60 flex-col bg-[#111111] text-white">
        <div className="flex h-16 items-center gap-2 border-b border-zinc-800 px-5">
          <img src="/logo.jpg" alt="GasTech" className="h-8 w-8 rounded-lg object-cover" />
          <span className="text-xl font-bold tracking-tight">
            Gas<span className="text-[#d32f2f]">Tech</span>
          </span>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(item.href + '/');
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-[#d32f2f] text-white'
                    : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-zinc-800 p-4">
          <div className="mb-3 text-xs">
            <div className="font-semibold text-white">{user.name}</div>
            <div className="text-zinc-400">{user.role}</div>
          </div>
          <button
            onClick={() => void logout()}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar
          </button>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto p-6 lg:p-8">{children}</main>
    </div>
  );
}
