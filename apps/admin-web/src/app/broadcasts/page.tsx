'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import {
  Bell,
  Bike,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  MessageCircle,
  RotateCcw,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { useAuth } from '@/lib/auth';
import { getFirebaseAuth, getFirebaseDb } from '@/lib/firebase';
import { buildWaLink } from '@/lib/orders';
import type { ServiceAreaDoc } from '@/lib/seed';

type Audience = 'COURIER' | 'CUSTOMER';
type Category = 'PROMO' | 'INFO' | 'PENTING';

interface BroadcastDoc {
  id: string;
  audience: Audience;
  category: Category;
  title: string;
  message: string;
  targetAreaId?: string | null;
  targetAreaName?: string | null;
  targetCourierId?: string | null;
  targetCourierName?: string | null;
  active: boolean;
  recipientCount?: number | null;
  createdBy: string;
  createdAt?: Timestamp;
}

interface CourierLite {
  id: string;
  name: string;
  phone: string;
  status: 'ACTIVE' | 'SUSPENDED';
  areaId?: string | null;
  areaName?: string | null;
}

interface CustomerDoc {
  id: string;
  waNumber: string;
  name?: string;
}

const CATEGORY_META: Record<Category, { label: string; badge: string }> = {
  PROMO: { label: 'Promo', badge: 'bg-amber-100 text-amber-800' },
  INFO: { label: 'Info', badge: 'bg-blue-100 text-blue-800' },
  PENTING: { label: 'Penting', badge: 'bg-red-100 text-[#d32f2f]' },
};

const COURIER_TEMPLATES = [
  {
    label: 'Bonus Harian',
    category: 'PROMO' as Category,
    title: 'Bonus Semangat Kurir Hari Ini!',
    message:
      'Halo rekan kurir GasTech! Selesaikan minimal 10 orderan hari ini dan dapatkan bonus saldo tambahan. Tetap aktifkan status ONLINE dan jaga pelayanan terbaik ya!',
  },
  {
    label: 'Info Operasional',
    category: 'INFO' as Category,
    title: 'Info Operasional GasTech',
    message:
      'Halo rekan kurir, pastikan aplikasi selalu diperbarui dan GPS aktif saat ONLINE agar orderan masuk tepat waktu. Terima kasih!',
  },
  {
    label: 'Pemberitahuan Penting',
    category: 'PENTING' as Category,
    title: 'Pemberitahuan Penting dari Admin',
    message:
      'Mohon perhatian untuk seluruh kurir GasTech. Harap segera cek saldo komisi dan konfirmasi ke admin jika ada kendala di lapangan.',
  },
];

const CUSTOMER_TEMPLATES = [
  {
    label: 'Promo Ongkir',
    category: 'PROMO' as Category,
    title: 'Promo Spesial GasTech Nunukan',
    message:
      'Halo Kak {nama}! 👋\nAda kabar spesial dari *GasTech Nunukan* 🛵🚗\n\nNikmati promo ongkir hemat untuk layanan Ojek, Kirim Barang, dan Titip Beli hari ini!\n\nLangsung balas chat ini kalau mau pesan ya Kak. Terima kasih sudah pakai GasTech! 🙏',
  },
  {
    label: 'Info Layanan',
    category: 'INFO' as Category,
    title: 'Layanan GasTech Siap Melayani',
    message:
      'Halo Kak {nama}! 👋\n*GasTech Nunukan* siap membantu kebutuhan antar penumpang, kirim paket, jastip belanja, dan carteran hari ini.\n\nCukup kirim pesan WhatsApp, kurir kami langsung meluncur! 🛵💨',
  },
];

function formatTime(ts?: Timestamp): string {
  if (!ts) return 'Baru saja';
  return ts.toDate().toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renderCustomerMessage(template: string, name?: string): string {
  const cleanName = (name ?? '').trim() || 'Pelanggan Setia';
  return template.replace(/\{nama\}/gi, cleanName);
}

export default function BroadcastsPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Audience>('COURIER');
  const [broadcasts, setBroadcasts] = useState<BroadcastDoc[]>([]);
  const [couriers, setCouriers] = useState<CourierLite[]>([]);
  const [areas, setAreas] = useState<ServiceAreaDoc[]>([]);
  const [customers, setCustomers] = useState<CustomerDoc[]>([]);

  // Form Kurir (APK)
  const [cCategory, setCCategory] = useState<Category>('INFO');
  const [cTitle, setCTitle] = useState('');
  const [cMessage, setCMessage] = useState('');
  const [cAreaId, setCAreaId] = useState('');
  const [cCourierId, setCCourierId] = useState('');
  const [sendingCourier, setSendingCourier] = useState(false);

  // Form Customer (WhatsApp)
  const [uCategory, setUCategory] = useState<Category>('PROMO');
  const [uTitle, setUTitle] = useState('');
  const [uMessage, setUMessage] = useState(CUSTOMER_TEMPLATES[0].message);
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<Set<string>>(new Set());
  const [sentCustomerIds, setSentCustomerIds] = useState<Set<string>>(new Set());
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [waGatewayUrl, setWaGatewayUrl] = useState('');
  const [autoSending, setAutoSending] = useState(false);
  const [autoProgress, setAutoProgress] = useState({ done: 0, failed: 0, total: 0 });
  const cancelAutoRef = useRef(false);

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const db = getFirebaseDb();
    const u1 = onSnapshot(
      query(collection(db, 'broadcasts'), orderBy('createdAt', 'desc')),
      (snap) =>
        setBroadcasts(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BroadcastDoc, 'id'>) })),
        ),
    );
    const u2 = onSnapshot(collection(db, 'couriers'), (snap) =>
      setCouriers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CourierLite, 'id'>) }))),
    );
    const u3 = onSnapshot(collection(db, 'serviceAreas'), (snap) =>
      setAreas(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ServiceAreaDoc, 'id'>) }))),
    );
    const u4 = onSnapshot(collection(db, 'customers'), (snap) =>
      setCustomers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustomerDoc, 'id'>) }))),
    );
    const u5 = onSnapshot(doc(db, 'settings', 'app'), (snap) => {
      if (snap.exists()) setWaGatewayUrl(String(snap.data().waGatewayUrl ?? '').trim());
    });
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, []);

  const courierBroadcasts = useMemo(
    () => broadcasts.filter((b) => b.audience === 'COURIER'),
    [broadcasts],
  );
  const customerBroadcasts = useMemo(
    () => broadcasts.filter((b) => b.audience === 'CUSTOMER'),
    [broadcasts],
  );

  const activeCouriers = useMemo(
    () => couriers.filter((c) => c.status === 'ACTIVE'),
    [couriers],
  );

  const targetCourierCount = useMemo(() => {
    if (cCourierId) return 1;
    if (cAreaId) return activeCouriers.filter((c) => c.areaId === cAreaId).length;
    return activeCouriers.length;
  }, [activeCouriers, cAreaId, cCourierId]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        (c.name ?? '').toLowerCase().includes(q) ||
        (c.waNumber ?? c.id).toLowerCase().includes(q),
    );
  }, [customers, customerSearch]);

  function showToast(msg: string) {
    setError('');
    setNotice(msg);
    setTimeout(() => setNotice(''), 4000);
  }

  async function onSendCourierBroadcast(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    const title = cTitle.trim();
    const message = cMessage.trim();
    if (!title || !message) {
      setError('Judul dan isi pemberitahuan kurir wajib diisi.');
      return;
    }

    setSendingCourier(true);
    setError('');
    try {
      const areaObj = areas.find((a) => a.id === cAreaId);
      const courierObj = couriers.find((c) => c.id === cCourierId);

      await addDoc(collection(getFirebaseDb(), 'broadcasts'), {
        audience: 'COURIER',
        category: cCategory,
        title,
        message,
        targetAreaId: areaObj ? areaObj.id : null,
        targetAreaName: areaObj ? areaObj.name : null,
        targetCourierId: courierObj ? courierObj.id : null,
        targetCourierName: courierObj ? courierObj.name : null,
        active: true,
        recipientCount: targetCourierCount,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setCTitle('');
      setCMessage('');
      setCAreaId('');
      setCCourierId('');
      showToast('Pemberitahuan berhasil dikirim ke APK Kurir!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim pemberitahuan kurir');
    } finally {
      setSendingCourier(false);
    }
  }

  async function toggleBroadcastActive(b: BroadcastDoc) {
    try {
      await updateDoc(doc(getFirebaseDb(), 'broadcasts', b.id), {
        active: !b.active,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status');
    }
  }

  async function removeBroadcast(id: string) {
    if (!window.confirm('Hapus pemberitahuan ini dari riwayat?')) return;
    try {
      await deleteDoc(doc(getFirebaseDb(), 'broadcasts', id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus pemberitahuan');
    }
  }

  function toggleSelectCustomer(id: string) {
    setSelectedCustomerIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllFiltered() {
    const allSelected =
      filteredCustomers.length > 0 &&
      filteredCustomers.every((c) => selectedCustomerIds.has(c.id));
    setSelectedCustomerIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        filteredCustomers.forEach((c) => next.delete(c.id));
      } else {
        filteredCustomers.forEach((c) => next.add(c.id));
      }
      return next;
    });
  }

  function markCustomerSent(id: string) {
    setSentCustomerIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }

  async function copySelectedNumbers() {
    const list = (
      selectedCustomerIds.size > 0
        ? customers.filter((c) => selectedCustomerIds.has(c.id))
        : filteredCustomers
    ).map((c) => c.waNumber || c.id);
    if (list.length === 0) {
      setError('Tidak ada nomor pelanggan untuk disalin.');
      return;
    }
    await navigator.clipboard.writeText(list.join('\n'));
    showToast(`${list.length} nomor WhatsApp pelanggan disalin ke clipboard.`);
  }

  async function copyCustomerMessage() {
    if (!uMessage.trim()) return;
    await navigator.clipboard.writeText(uMessage.trim());
    showToast('Teks pesan promo disalin ke clipboard.');
  }

  async function onAutoSendFonnte() {
    const base = waGatewayUrl.replace(/\/+$/, '');
    if (!base) {
      setError('Atur "URL WA Gateway — Meta Cloud API (Vercel)" terlebih dahulu di menu Pengaturan.');
      return;
    }
    if (!uMessage.trim()) {
      setError('Isi pesan WhatsApp terlebih dahulu.');
      return;
    }
    const recipients = (
      selectedCustomerIds.size > 0
        ? customers.filter((c) => selectedCustomerIds.has(c.id))
        : filteredCustomers
    ).filter((c) => !sentCustomerIds.has(c.id));

    if (recipients.length === 0) {
      setError('Semua pelanggan terpilih sudah berstatus Terkirim (atau daftar kosong).');
      return;
    }

    if (
      !window.confirm(
        `Kirim pesan otomatis via WA Gateway ke ${recipients.length} pelanggan dengan jeda aman 4–7 detik per pesan?`,
      )
    ) {
      return;
    }

    cancelAutoRef.current = false;
    setAutoSending(true);
    setError('');
    setAutoProgress({ done: 0, failed: 0, total: recipients.length });

    let done = 0;
    let failed = 0;
    const idToken = await getFirebaseAuth().currentUser?.getIdToken();

    for (let i = 0; i < recipients.length; i++) {
      if (cancelAutoRef.current) break;
      const c = recipients[i];
      const wa = c.waNumber || c.id;
      const personalized = renderCustomerMessage(uMessage, c.name);
      try {
        const res = await fetch(`${base}/api/wa-send`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken ?? ''}`,
          },
          body: JSON.stringify({ to: wa, message: personalized }),
        });
        const json = (await res.json().catch(() => ({}))) as { ok?: boolean };
        if (res.ok && json.ok) {
          done++;
          markCustomerSent(c.id);
        } else {
          failed++;
        }
      } catch {
        failed++;
      }
      setAutoProgress({ done, failed, total: recipients.length });

      // Jeda acak 4–7 detik antar pengiriman untuk keamanan anti-banned WhatsApp
      if (i + 1 < recipients.length && !cancelAutoRef.current) {
        const ms = 4000 + Math.floor(Math.random() * 3000);
        await new Promise((r) => setTimeout(r, ms));
      }
    }

    setAutoSending(false);
    showToast(
      `Broadcast Fonnte selesai: ${done} terkirim${failed > 0 ? `, ${failed} gagal` : ''}.`,
    );
  }

  async function onSaveCustomerBroadcast(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    const title = uTitle.trim();
    const message = uMessage.trim();
    if (!title || !message) {
      setError('Judul dan isi pesan WhatsApp customer wajib diisi.');
      return;
    }

    setSavingCustomer(true);
    setError('');
    try {
      const count =
        sentCustomerIds.size > 0
          ? sentCustomerIds.size
          : selectedCustomerIds.size > 0
            ? selectedCustomerIds.size
            : customers.length;

      await addDoc(collection(getFirebaseDb(), 'broadcasts'), {
        audience: 'CUSTOMER',
        category: uCategory,
        title,
        message,
        targetAreaId: null,
        targetAreaName: null,
        targetCourierId: null,
        targetCourierName: null,
        active: true,
        recipientCount: count,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast('Arsip broadcast WhatsApp customer tersimpan!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan arsip broadcast');
    } finally {
      setSavingCustomer(false);
    }
  }

  return (
    <AdminShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[#111111]">
            <Bell className="h-6 w-6 text-[#d32f2f]" />
            Pemberitahuan & Promo
          </h1>
          <p className="text-sm text-zinc-500">
            Kirim pengumuman terpisah untuk <strong>Kurir (via APK)</strong> dan{' '}
            <strong>Pelanggan (via WhatsApp)</strong>.
          </p>
        </div>

        {/* Tab Pemisah Kurir vs Customer */}
        <div className="inline-flex rounded-xl border border-zinc-200 bg-white p-1 shadow-xs">
          <button
            type="button"
            onClick={() => {
              setTab('COURIER');
              setError('');
            }}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
              tab === 'COURIER'
                ? 'bg-[#d32f2f] text-white'
                : 'text-zinc-600 hover:bg-zinc-100'
            }`}
          >
            <Bike className="h-4 w-4" />
            Kurir (APK)
            <span
              className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                tab === 'COURIER' ? 'bg-white/20 text-white' : 'bg-zinc-100 text-zinc-600'
              }`}
            >
              {activeCouriers.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('CUSTOMER');
              setError('');
            }}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
              tab === 'CUSTOMER'
                ? 'bg-green-600 text-white'
                : 'text-zinc-600 hover:bg-zinc-100'
            }`}
          >
            <Users className="h-4 w-4" />
            Customer (WhatsApp)
            <span
              className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                tab === 'CUSTOMER' ? 'bg-white/20 text-white' : 'bg-zinc-100 text-zinc-600'
              }`}
            >
              {customers.length}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg bg-red-50 px-4 py-2.5 text-xs font-medium text-[#d32f2f]">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-lg bg-green-50 px-4 py-2.5 text-xs font-medium text-green-700">
          {notice}
        </div>
      )}

      {/* ==================== TAB KURIR (APK) ==================== */}
      {tab === 'COURIER' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={(e) => void onSendCourierBroadcast(e)}
            className="rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-5"
          >
            <h2 className="text-base font-bold text-[#111111]">Kirim Pemberitahuan ke APK Kurir</h2>
            <p className="mb-4 text-xs text-zinc-500">
              Pesan akan langsung muncul realtime di menu Pemberitahuan APK Kurir.
            </p>

            <div className="mb-3">
              <div className="mb-1.5 text-xs font-semibold text-zinc-600">Template Cepat</div>
              <div className="grid grid-cols-3 gap-1.5">
                {COURIER_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    title={tpl.label}
                    onClick={() => {
                      setCCategory(tpl.category);
                      setCTitle(tpl.title);
                      setCMessage(tpl.message);
                    }}
                    className="cursor-pointer truncate rounded-full border border-zinc-200 bg-zinc-50 px-2 py-1.5 text-center text-[11px] font-medium text-zinc-700 hover:border-[#d32f2f] hover:text-[#d32f2f]"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">Kategori</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['INFO', 'PROMO', 'PENTING'] as Category[]).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCCategory(cat)}
                      className={`cursor-pointer rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                        cCategory === cat
                          ? 'border-[#d32f2f] bg-red-50 text-[#d32f2f]'
                          : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                      }`}
                    >
                      {CATEGORY_META[cat].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-700">
                    Target Wilayah
                  </label>
                  <select
                    value={cAreaId}
                    disabled={Boolean(cCourierId)}
                    onChange={(e) => setCAreaId(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs disabled:bg-zinc-100"
                  >
                    <option value="">Semua Wilayah</option>
                    {areas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-700">
                    Target Kurir
                  </label>
                  <select
                    value={cCourierId}
                    onChange={(e) => {
                      setCCourierId(e.target.value);
                      if (e.target.value) setCAreaId('');
                    }}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="">Semua Kurir Aktif</option>
                    {activeCouriers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.phone})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">Judul</label>
                <input
                  value={cTitle}
                  onChange={(e) => setCTitle(e.target.value)}
                  maxLength={120}
                  placeholder="Contoh: Bonus 10 Order Hari Ini"
                  className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">Isi Pesan</label>
                <textarea
                  value={cMessage}
                  onChange={(e) => setCMessage(e.target.value)}
                  rows={5}
                  maxLength={2000}
                  placeholder="Tulis info promo, bonus, atau pengumuman untuk kurir..."
                  className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={sendingCourier}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#d32f2f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#b71c1c] disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                {sendingCourier
                  ? 'Mengirim...'
                  : `Kirim ke APK Kurir (${targetCourierCount} kurir)`}
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-7">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-[#111111]">
                Riwayat Pemberitahuan Kurir ({courierBroadcasts.length})
              </h2>
              <span className="text-xs text-zinc-400">Tampil realtime di APK jika Aktif</span>
            </div>

            {courierBroadcasts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-200 py-12 text-center text-sm text-zinc-400">
                Belum ada pemberitahuan yang dikirim ke kurir.
              </div>
            ) : (
              <div className="space-y-3">
                {courierBroadcasts.map((b) => (
                  <div
                    key={b.id}
                    className={`rounded-xl border p-4 ${
                      b.active
                        ? 'border-zinc-200 bg-white'
                        : 'border-zinc-200 bg-zinc-50 opacity-70'
                    }`}
                  >
                    <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="mb-1 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              CATEGORY_META[b.category]?.badge ?? 'bg-zinc-100 text-zinc-700'
                            }`}
                          >
                            {CATEGORY_META[b.category]?.label ?? b.category}
                          </span>
                          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600">
                            {b.targetCourierName
                              ? `Kurir: ${b.targetCourierName}`
                              : b.targetAreaName
                                ? `Wilayah: ${b.targetAreaName}`
                                : 'Semua Kurir'}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              b.active
                                ? 'bg-green-100 text-green-700'
                                : 'bg-zinc-200 text-zinc-600'
                            }`}
                          >
                            {b.active ? 'Tampil di APK' : 'Disembunyikan'}
                          </span>
                        </div>
                        <h3 className="font-bold text-[#111111]">{b.title}</h3>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void toggleBroadcastActive(b)}
                          title={b.active ? 'Sembunyikan dari APK' : 'Tampilkan di APK'}
                          className="cursor-pointer rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100"
                        >
                          {b.active ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeBroadcast(b.id)}
                          title="Hapus"
                          className="cursor-pointer rounded-lg border border-zinc-200 p-1.5 text-zinc-500 hover:border-red-200 hover:bg-red-50 hover:text-[#d32f2f]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <p className="whitespace-pre-line text-sm text-zinc-700">{b.message}</p>
                    <div className="mt-2 text-[11px] text-zinc-400">
                      Dikirim {formatTime(b.createdAt)}
                      {b.recipientCount != null ? ` • Target ${b.recipientCount} kurir` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB CUSTOMER (WHATSAPP) ==================== */}
      {tab === 'CUSTOMER' && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Form Pesan WhatsApp Customer */}
            <form
              onSubmit={(e) => void onSaveCustomerBroadcast(e)}
              className="rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-5"
            >
              <h2 className="text-base font-bold text-[#111111]">
                Siapkan Pesan WhatsApp Customer
              </h2>
              <p className="mb-4 text-xs text-zinc-500">
                Gunakan <code className="rounded bg-zinc-100 px-1">{'{nama}'}</code> agar nama
                pelanggan otomatis terisi saat tombol <strong>Kirim WA</strong> diklik.
              </p>

              <div className="mb-3">
                <div className="mb-1.5 text-xs font-semibold text-zinc-600">Template Cepat</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {CUSTOMER_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      title={tpl.label}
                      onClick={() => {
                        setUCategory(tpl.category);
                        setUTitle(tpl.title);
                        setUMessage(tpl.message);
                      }}
                      className="cursor-pointer truncate rounded-full border border-zinc-200 bg-zinc-50 px-2 py-1.5 text-center text-[11px] font-medium text-zinc-700 hover:border-green-600 hover:text-green-700"
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-700">Kategori</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['PROMO', 'INFO', 'PENTING'] as Category[]).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setUCategory(cat)}
                        className={`cursor-pointer rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                          uCategory === cat
                            ? 'border-green-600 bg-green-50 text-green-700'
                            : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                        }`}
                      >
                        {CATEGORY_META[cat].label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-700">
                    Judul Promo / Info (untuk arsip admin)
                  </label>
                  <input
                    value={uTitle}
                    onChange={(e) => setUTitle(e.target.value)}
                    maxLength={120}
                    placeholder="Contoh: Promo Akhir Pekan Ongkir Hemat"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                    required
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-700">
                    Isi Pesan WhatsApp
                  </label>
                  <textarea
                    value={uMessage}
                    onChange={(e) => setUMessage(e.target.value)}
                    rows={6}
                    maxLength={2000}
                    placeholder="Halo Kak {nama}, ada promo spesial dari GasTech..."
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                    required
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void copyCustomerMessage()}
                    className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                  >
                    <Copy className="h-3.5 w-3.5" /> Salin Pesan
                  </button>
                  <button
                    type="submit"
                    disabled={savingCustomer}
                    className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {savingCustomer ? 'Menyimpan...' : 'Simpan ke Riwayat'}
                  </button>
                </div>
              </div>
            </form>

            {/* Daftar Pelanggan & Tombol Kirim WA */}
            <div className="rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-7">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#111111]">
                    Daftar Customer ({filteredCustomers.length})
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Terkirim sesi ini: <strong>{sentCustomerIds.size}</strong> pelanggan
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Cari nama / nomor WA..."
                    className="w-44 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs"
                  />
                  {autoSending ? (
                    <button
                      type="button"
                      onClick={() => {
                        cancelAutoRef.current = true;
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#d32f2f] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#b71c1c]"
                    >
                      Stop ({autoProgress.done + autoProgress.failed}/{autoProgress.total})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void onAutoSendFonnte()}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-700"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Kirim Otomatis (WA Gateway)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void copySelectedNumbers()}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Salin Nomor ({selectedCustomerIds.size || filteredCustomers.length})
                  </button>
                  {sentCustomerIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setSentCustomerIds(new Set())}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs text-zinc-600 hover:bg-zinc-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Reset Status
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-[420px] overflow-y-auto rounded-lg border border-zinc-200">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-zinc-200 bg-zinc-50 uppercase text-zinc-500">
                    <tr>
                      <th className="w-10 px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={
                            filteredCustomers.length > 0 &&
                            filteredCustomers.every((c) => selectedCustomerIds.has(c.id))
                          }
                          onChange={toggleSelectAllFiltered}
                        />
                      </th>
                      <th className="px-3 py-2.5">Pelanggan</th>
                      <th className="px-3 py-2.5">WhatsApp</th>
                      <th className="px-3 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {filteredCustomers.length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-zinc-400">
                          Belum ada data pelanggan.
                        </td>
                      </tr>
                    )}
                    {filteredCustomers.map((c) => {
                      const wa = c.waNumber || c.id;
                      const isSent = sentCustomerIds.has(c.id);
                      const personalized = renderCustomerMessage(uMessage, c.name);
                      return (
                        <tr key={c.id} className={isSent ? 'bg-green-50/50' : undefined}>
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              checked={selectedCustomerIds.has(c.id)}
                              onChange={() => toggleSelectCustomer(c.id)}
                            />
                          </td>
                          <td className="px-3 py-2.5 font-medium text-[#111111]">
                            {c.name || '-'}
                          </td>
                          <td className="px-3 py-2.5 text-zinc-600">{wa}</td>
                          <td className="px-3 py-2.5 text-right">
                            <a
                              href={buildWaLink(wa, personalized)}
                              target="_blank"
                              rel="noreferrer"
                              onClick={() => markCustomerSent(c.id)}
                              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold transition ${
                                isSent
                                  ? 'border border-green-300 bg-green-100 text-green-800'
                                  : 'bg-green-600 text-white hover:bg-green-700'
                              }`}
                            >
                              {isSent ? (
                                <>
                                  <Check className="h-3.5 w-3.5" /> Terkirim
                                </>
                              ) : (
                                <>
                                  <MessageCircle className="h-3.5 w-3.5" /> Kirim WA
                                </>
                              )}
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Riwayat Broadcast Customer */}
          <div className="rounded-xl border border-zinc-200 bg-white p-5">
            <h2 className="mb-4 text-base font-bold text-[#111111]">
              Riwayat Broadcast WhatsApp Customer ({customerBroadcasts.length})
            </h2>
            {customerBroadcasts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-200 py-8 text-center text-sm text-zinc-400">
                Belum ada riwayat broadcast customer tersimpan.
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {customerBroadcasts.map((b) => (
                  <div key={b.id} className="rounded-xl border border-zinc-200 p-4">
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            CATEGORY_META[b.category]?.badge ?? 'bg-zinc-100 text-zinc-700'
                          }`}
                        >
                          {CATEGORY_META[b.category]?.label ?? b.category}
                        </span>
                        <h3 className="mt-1 font-bold text-[#111111]">{b.title}</h3>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setUCategory(b.category);
                            setUTitle(b.title);
                            setUMessage(b.message);
                            showToast('Pesan dimuat ulang ke form WhatsApp.');
                          }}
                          className="cursor-pointer rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                        >
                          Pakai Lagi
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeBroadcast(b.id)}
                          title="Hapus"
                          className="cursor-pointer rounded-lg border border-zinc-200 p-1.5 text-zinc-500 hover:border-red-200 hover:bg-red-50 hover:text-[#d32f2f]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    <p className="whitespace-pre-line text-xs text-zinc-700">{b.message}</p>
                    <div className="mt-2 text-[11px] text-zinc-400">
                      Disimpan {formatTime(b.createdAt)}
                      {b.recipientCount != null ? ` • ${b.recipientCount} customer` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </AdminShell>
  );
}
