'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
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
  Menu,
  X,
  PanelLeftClose,
  Volume2,
  VolumeX,
  Bell,
  MessageSquare,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { getFirebaseDb, isFirebaseConfigured } from '@/lib/firebase';
import { playNotificationChime } from '@/lib/sound';

const NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/orders', label: 'Order WA', icon: ClipboardList },
  { href: '/tracker', label: 'Live Tracker', icon: Navigation },
  { href: '/payments', label: 'Pembayaran', icon: Wallet },
  { href: '/finance', label: 'Keuangan Kurir', icon: Banknote },
  { href: '/couriers', label: 'Kurir', icon: Bike },
  { href: '/chat', label: 'Chat Kurir', icon: MessageSquare },
  { href: '/customers', label: 'Pelanggan WA', icon: Users },
  { href: '/broadcasts', label: 'Pemberitahuan', icon: Bell },
  { href: '/areas', label: 'Wilayah Layanan', icon: MapPin },
  { href: '/tariff', label: 'Cek Tarif', icon: Calculator },
  { href: '/admins', label: 'Admin', icon: ShieldCheck },
  { href: '/settings', label: 'Pengaturan', icon: Settings },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const initPaidRef = useRef(false);
  const initWdRef = useRef(false);
  const initChatRef = useRef(false);
  const prevPaidCountRef = useRef(0);
  const prevWdCountRef = useRef(0);
  const prevChatUnreadRef = useRef(0);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [loading, user, router]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Notifikasi suara realtime saat kurir menandai SUDAH BAYAR atau ajukan Tarik Saldo
  useEffect(() => {
    if (!user || !isFirebaseConfigured) return;
    const db = getFirebaseDb();
    const u1 = onSnapshot(
      query(collection(db, 'orders'), where('status', '==', 'COMPLETED')),
      (snap) => {
        const unsettled = snap.docs.filter((d) => !d.data().settled).length;
        if (initPaidRef.current && unsettled > prevPaidCountRef.current && soundOn) {
          playNotificationChime();
        }
        prevPaidCountRef.current = unsettled;
        initPaidRef.current = true;
      },
    );
    const u2 = onSnapshot(
      query(collection(db, 'withdrawals'), where('status', '==', 'REQUESTED')),
      (snap) => {
        const cnt = snap.size;
        if (initWdRef.current && cnt > prevWdCountRef.current && soundOn) {
          playNotificationChime();
        }
        prevWdCountRef.current = cnt;
        initWdRef.current = true;
      },
    );
    const u3 = onSnapshot(collection(db, 'courierChats'), (snap) => {
      let totalUnread = 0;
      snap.docs.forEach((d) => {
        totalUnread += Number(d.data().unreadByAdmin ?? 0);
      });
      setUnreadChatCount(totalUnread);
      if (initChatRef.current && totalUnread > prevChatUnreadRef.current && soundOn) {
        playNotificationChime();
      }
      prevChatUnreadRef.current = totalUnread;
      initChatRef.current = true;
    });
    return () => {
      u1();
      u2();
      u3();
    };
  }, [user, soundOn]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f4f5] text-sm text-zinc-500">
        Memuat panel GasTech...
      </div>
    );
  }

  const navContent = (
    <>
      <div className="flex h-16 items-center justify-between border-b border-zinc-800 px-4">
        <div className="flex items-center gap-2">
          <img src="/logo.jpg" alt="GasTech" className="h-8 w-8 rounded-lg object-cover" />
          <span className="text-xl font-bold tracking-tight">
            Gas<span className="text-[#d32f2f]">Tech</span>
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            setSidebarOpen(false);
            setMobileOpen(false);
          }}
          title="Tutup menu"
          className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
        >
          <PanelLeftClose className="hidden h-4 w-4 lg:block" />
          <X className="h-5 w-5 lg:hidden" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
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
              <Icon className="h-4 w-4 shrink-0" />
              <span className="flex-1">{item.label}</span>
              {item.href === '/chat' && unreadChatCount > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#d32f2f] px-1.5 text-[10px] font-bold text-white ring-1 ring-white/30">
                  {unreadChatCount > 99 ? '99+' : unreadChatCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-zinc-800 p-4">
        <div className="mb-3 flex items-center justify-between text-xs">
          <div>
            <div className="font-semibold text-white">{user.name}</div>
            <div className="text-zinc-400">{user.role}</div>
          </div>
          <button
            type="button"
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              if (next) playNotificationChime();
            }}
            title={soundOn ? 'Matikan suara notifikasi' : 'Nyalakan suara notifikasi'}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            {soundOn ? <Volume2 className="h-4 w-4 text-green-400" /> : <VolumeX className="h-4 w-4" />}
          </button>
        </div>
        <button
          onClick={() => void logout()}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
        >
          <LogOut className="h-3.5 w-3.5" />
          Keluar
        </button>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen bg-[#f4f4f5]">
      {/* Desktop Sidebar */}
      {sidebarOpen && (
        <aside className="hidden w-60 shrink-0 flex-col bg-[#111111] text-white lg:flex">
          {navContent}
        </aside>
      )}

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <aside className="flex w-64 flex-col bg-[#111111] text-white shadow-xl">
            {navContent}
          </aside>
          <div
            className="flex-1 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar saat sidebar tertutup (desktop) atau di layar HP */}
        <header
          className={`flex h-14 items-center gap-3 border-b border-zinc-200 bg-white px-4 ${
            sidebarOpen ? 'lg:hidden' : ''
          }`}
        >
          <button
            type="button"
            onClick={() => {
              if (window.innerWidth >= 1024) setSidebarOpen(true);
              else setMobileOpen(true);
            }}
            title="Buka menu"
            className="rounded-lg border border-zinc-200 p-2 text-[#111111] hover:bg-zinc-100"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-2">
            <img src="/logo.jpg" alt="GasTech" className="h-7 w-7 rounded-md object-cover" />
            <span className="text-lg font-bold text-[#111111]">
              Gas<span className="text-[#d32f2f]">Tech</span>
            </span>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
