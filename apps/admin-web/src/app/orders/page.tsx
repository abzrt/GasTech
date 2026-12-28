'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Plus,
  MessageCircle,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Trash2,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { useAuth } from '@/lib/auth';
import { getFirebaseAuth, getFirebaseDb } from '@/lib/firebase';
import {
  calcCommission,
  haversineKm,
  normalizePhone,
  parseLocation,
  pointInPolygon,
  rupiah,
  ZONE_CLASS_LABEL,
} from '@/lib/geo';
import {
  buildWaLink,
  generateOrderCode,
  generateUniqueCode,
  SERVICE_LABEL,
  settleOrderToCourier,
  STATUS_LABEL,
  syncPublicTracking,
  waCompletedTemplate,
  waCourierAssignedTemplate,
  waQuoteTemplate,
  type OrderDoc,
  type OrderStatus,
  type PaymentTiming,
  type ServiceType,
  type ShoppingItem,
  type VehicleType,
} from '@/lib/orders';
import { isCourierTrulyOnline } from '@/lib/places';
import { DEFAULT_SETTINGS, type AppSettings, type ServiceAreaDoc } from '@/lib/seed';

interface CourierItem {
  id: string;
  name: string;
  phone: string;
  vehicleType: VehicleType;
  vehicleName?: string;
  plate?: string;
  status: 'ACTIVE' | 'SUSPENDED';
  isOnline: boolean;
  lastSeenAt?: { seconds: number } | null;
  balance: number;
  areaId?: string | null;
}

export default function OrdersPage() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [couriers, setCouriers] = useState<CourierItem[]>([]);
  const [areas, setAreas] = useState<ServiceAreaDoc[]>([]);
  const [places, setPlaces] = useState<{ id: string; name: string; lat: number; lng: number; address?: string }[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const [showForm, setShowForm] = useState(false);
  const [filter, setFilter] = useState<'ALL' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED'>('ACTIVE');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [simulating, setSimulating] = useState(false);

  // Form Order Cepat
  const [customerWa, setCustomerWa] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [serviceType, setServiceType] = useState<ServiceType>('RIDE');
  const [vehicleType, setVehicleType] = useState<VehicleType>('MOTOR');
  const [pickupAddress, setPickupAddress] = useState('');
  const [pickupCoord, setPickupCoord] = useState('4.135, 117.665');
  const [dropoffAddress, setDropoffAddress] = useState('');
  const [dropoffCoord, setDropoffCoord] = useState('4.142, 117.672');
  const [customFare, setCustomFare] = useState('');
  const [paymentTiming, setPaymentTiming] = useState<PaymentTiming>('ON_DELIVERY');
  const [courierId, setCourierId] = useState('');
  const [note, setNote] = useState('');
  const [charterSchedule, setCharterSchedule] = useState('');
  const [charterDuration, setCharterDuration] = useState('');
  const [items, setItems] = useState<ShoppingItem[]>([{ name: '', qty: 1, estPrice: 0 }]);

  // Inline editor khusus jadwal & lama carteran
  const [editingCharterId, setEditingCharterId] = useState<string | null>(null);
  const [editCharterSchedule, setEditCharterSchedule] = useState('');
  const [editCharterDuration, setEditCharterDuration] = useState('');
  const [editCharterVehicle, setEditCharterVehicle] = useState<VehicleType>('MOTOR');
  const [editCharterFare, setEditCharterFare] = useState('');

  useEffect(() => {
    const db = getFirebaseDb();
    const u1 = onSnapshot(query(collection(db, 'orders'), orderBy('createdAt', 'desc')), (snap) =>
      setOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrderDoc, 'id'>) }))),
    );
    const u2 = onSnapshot(collection(db, 'couriers'), (snap) =>
      setCouriers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CourierItem, 'id'>) }))),
    );
    const u3 = onSnapshot(collection(db, 'serviceAreas'), (snap) =>
      setAreas(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ServiceAreaDoc, 'id'>) }))),
    );
    const u4 = onSnapshot(doc(db, 'settings', 'app'), (snap) => {
      if (snap.exists()) setSettings({ ...DEFAULT_SETTINGS, ...(snap.data() as Partial<AppSettings>) });
    });
    const u5 = onSnapshot(collection(db, 'places'), (snap) =>
      setPlaces(
        snap.docs.map((d) => {
          const x = d.data();
          return { id: d.id, name: String(x.name ?? ''), lat: Number(x.lat), lng: Number(x.lng), address: x.address };
        }),
      ),
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, []);

  function locatePoint(lat: number, lng: number) {
    for (const a of areas) {
      if (!a.active || !pointInPolygon(lat, lng, a.polygon ?? [])) continue;
      const inCity = (a.zones ?? []).some((z) => pointInPolygon(lat, lng, z.polygon ?? []));
      return { areaId: a.id, areaName: a.name, inCity };
    }
    return null;
  }

  const previewQuote = useMemo(() => {
    const p = parseLocation(pickupCoord);
    const d = parseLocation(dropoffCoord);
    if (!p || !d || areas.length === 0) return null;
    const pickup = locatePoint(p.lat, p.lng);
    const dropoff = locatePoint(d.lat, d.lng);
    if (!pickup || !dropoff) return { error: 'Titik jemput/tujuan di luar wilayah layanan.' };
    if (pickup.areaId !== dropoff.areaId) {
      return { error: `Order antar wilayah tidak dilayani (${pickup.areaName} → ${dropoff.areaName}).` };
    }
    const custom = Number(customFare || 0);
    let zoneClass: 'CITY' | 'OUTSIDE' | 'CUSTOM' = 'CITY';
    let fare = 0;
    if (vehicleType === 'CAR') {
      if (custom <= 0) return { error: 'Isi tarif mobil sesuai kesepakatan.' };
      zoneClass = 'CUSTOM';
      fare = custom;
    } else {
      zoneClass = pickup.inCity && dropoff.inCity ? 'CITY' : 'OUTSIDE';
      fare = zoneClass === 'CITY' ? settings.tariffMotorCity : settings.tariffMotorOutside;
      if (custom > 0) fare = custom;
    }
    const shoppingTotal =
      serviceType === 'SHOP'
        ? items.reduce((s, it) => s + Math.max(0, it.qty) * Math.max(0, it.estPrice), 0)
        : 0;
    const commission = calcCommission(fare, settings.commissionPercent);
    const distanceKm = Math.round(haversineKm(p.lat, p.lng, d.lat, d.lng) * 10) / 10;
    return {
      pickupLat: p.lat,
      pickupLng: p.lng,
      dropoffLat: d.lat,
      dropoffLng: d.lng,
      areaId: pickup.areaId,
      areaName: pickup.areaName,
      zoneClass,
      distanceKm,
      fare,
      shoppingTotal,
      commission,
      courierNet: fare - commission,
    };
  }, [pickupCoord, dropoffCoord, areas, vehicleType, customFare, settings, serviceType, items]);

  // Daftar ID kurir yang sedang mengantar order aktif (tidak idle)
  const busyCourierIds = useMemo(() => {
    const busy = new Set<string>();
    for (const o of orders) {
      if (o.courierId && o.status !== 'COMPLETED' && o.status !== 'CANCELLED') {
        busy.add(o.courierId);
      }
    }
    return busy;
  }, [orders]);

  const availableCouriers = useMemo(
    () =>
      couriers.filter(
        (c) =>
          c.status === 'ACTIVE' &&
          c.vehicleType === vehicleType &&
          c.balance >= settings.courierMinBalance &&
          !busyCourierIds.has(c.id),
      ),
    [couriers, vehicleType, settings.courierMinBalance, busyCourierIds],
  );

  async function onCreateOrder(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!previewQuote || 'error' in previewQuote) {
      return setError(previewQuote?.error ?? 'Pastikan lokasi dan wilayah layanan valid.');
    }
    const wa = normalizePhone(customerWa);
    if (wa.length < 9) return setError('Nomor WhatsApp pelanggan tidak valid.');

    setBusy(true);
    try {
      const db = getFirebaseDb();
      const selectedCourier = couriers.find((c) => c.id === courierId) ?? null;
      const totalAmount = previewQuote.fare + previewQuote.shoppingTotal;
      const uniqueCode = paymentTiming === 'UPFRONT' ? generateUniqueCode() : 0;
      const initialStatus: OrderStatus =
        paymentTiming === 'UPFRONT'
          ? 'WAITING_PAYMENT'
          : selectedCourier
            ? 'ACCEPTED'
            : 'SEARCHING';

      const cleanItems =
        serviceType === 'SHOP'
          ? items.filter((i) => i.name.trim() !== '').map((i) => ({ ...i, name: i.name.trim() }))
          : [];

      // Simpan / perbarui data pelanggan berdasarkan nomor WA
      await setDoc(
        doc(db, 'customers', wa),
        {
          waNumber: wa,
          name: customerName.trim() || 'Pelanggan WA',
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      const code = generateOrderCode();
      await addDoc(collection(db, 'orders'), {
        code,
        serviceType,
        vehicleType,
        status: initialStatus,
        pickupAddress: pickupAddress.trim(),
        pickupLat: previewQuote.pickupLat,
        pickupLng: previewQuote.pickupLng,
        dropoffAddress: dropoffAddress.trim(),
        dropoffLat: previewQuote.dropoffLat,
        dropoffLng: previewQuote.dropoffLng,
        distanceKm: previewQuote.distanceKm,
        zoneClass: previewQuote.zoneClass,
        fare: previewQuote.fare,
        shoppingTotal: previewQuote.shoppingTotal,
        commission: previewQuote.commission,
        courierNet: previewQuote.courierNet,
        note: note.trim() || null,
        charterSchedule: serviceType === 'CHARTER' ? charterSchedule.trim() || null : null,
        charterDuration: serviceType === 'CHARTER' ? charterDuration.trim() || null : null,
        customerWa: wa,
        customerName: customerName.trim() || 'Pelanggan',
        courierId: selectedCourier?.id ?? null,
        courierName: selectedCourier?.name ?? null,
        areaId: previewQuote.areaId,
        areaName: previewQuote.areaName,
        payment: {
          timing: paymentTiming,
          method: paymentTiming === 'UPFRONT' ? 'QRIS' : null,
          amount: totalAmount,
          uniqueCode,
          status: 'PENDING',
          markedBy: null,
          paidAt: null,
          flagged: false,
          flagNote: null,
        },
        items: cleanItems,
        settled: false,
        createdBy: user?.uid ?? 'admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        completedAt: null,
      });

      await syncPublicTracking({
        code,
        status: initialStatus,
        serviceType,
        areaName: previewQuote.areaName,
        courierName: selectedCourier?.name ?? null,
      });

      setShowForm(false);
      setCustomerWa('');
      setCustomerName('');
      setPickupAddress('');
      setDropoffAddress('');
      setCustomFare('');
      setCourierId('');
      setNote('');
      setCharterSchedule('');
      setCharterDuration('');
      setItems([{ name: '', qty: 1, estPrice: 0 }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat order');
    } finally {
      setBusy(false);
    }
  }

  async function onSimulateOrder(mode: 'RIDE' | 'SHOP' | 'WA_LEAD') {
    const activeArea = areas.find((a) => a.active);
    if (!activeArea) {
      setActionMsg('Belum ada wilayah aktif. Isi data awal wilayah dulu di Dashboard/Wilayah.');
      return;
    }
    const isWaLead = mode === 'WA_LEAD';
    const targetCourier = isWaLead
      ? null
      : (couriers.find((c) => c.status === 'ACTIVE' && c.isOnline) ??
        couriers.find((c) => c.status === 'ACTIVE'));
    if (!isWaLead && !targetCourier) {
      setActionMsg('Belum ada akun kurir aktif. Tambahkan kurir dulu di menu Kurir.');
      return;
    }

    setSimulating(true);
    try {
      const db = getFirebaseDb();
      const isShop = mode === 'SHOP';
      const fare = targetCourier?.vehicleType === 'CAR' ? 25000 : settings.tariffMotorCity;
      const simItems: ShoppingItem[] = isShop
        ? [
            { name: 'Nasi Goreng Spesial', qty: 2, estPrice: 20000 },
            { name: 'Es Teh Manis', qty: 2, estPrice: 5000 },
          ]
        : [];
      const shoppingTotal = simItems.reduce((s, i) => s + i.qty * i.estPrice, 0);
      const commission = calcCommission(fare, settings.commissionPercent);
      const code = generateOrderCode();

      await setDoc(
        doc(db, 'customers', '6281234567890'),
        { waNumber: '6281234567890', name: 'Budi (Simulasi)', updatedAt: serverTimestamp() },
        { merge: true },
      );

      await addDoc(collection(db, 'orders'), {
        code,
        serviceType: isShop ? 'SHOP' : 'RIDE',
        vehicleType: targetCourier?.vehicleType ?? 'MOTOR',
        status: isWaLead ? 'SEARCHING' : 'ACCEPTED',
        pickupAddress: isWaLead
          ? 'Sesuai chat WA pelanggan'
          : isShop
            ? 'Warung Makan Nunukan (Simulasi Jastip)'
            : 'Alun-Alun Nunukan (Simulasi)',
        pickupLat: 4.135,
        pickupLng: 117.665,
        dropoffAddress: isWaLead ? 'Sesuai chat WA pelanggan' : 'Pelabuhan Tunon Taka (Simulasi)',
        dropoffLat: 4.142,
        dropoffLng: 117.672,
        distanceKm: 1.1,
        zoneClass: targetCourier?.vehicleType === 'CAR' ? 'CUSTOM' : 'CITY',
        fare,
        shoppingTotal,
        commission,
        courierNet: fare - commission,
        note: isWaLead
          ? 'Halo admin GasTech, saya mau pesan kurir custom. Mohon dibantu ya!'
          : isShop
            ? 'Simulasi Jastip / Titip Beli (jangan pedas, minta struk)'
            : 'Order simulasi pengujian APK Kurir',
        customerWa: '6281234567890',
        customerName: 'Budi (Simulasi WA)',
        courierId: targetCourier?.id ?? null,
        courierName: targetCourier?.name ?? null,
        areaId: activeArea.id,
        areaName: activeArea.name,
        payment: {
          timing: 'ON_DELIVERY',
          method: null,
          amount: fare + shoppingTotal,
          uniqueCode: 0,
          status: 'PENDING',
          markedBy: null,
          paidAt: null,
          flagged: false,
          flagNote: null,
        },
        items: simItems,
        settled: false,
        createdBy: user?.uid ?? 'admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        completedAt: null,
      });

      setActionMsg(
        isWaLead
          ? `Simulasi Chat WA ${code} masuk ke daftar Orderan Masuk semua kurir ONLINE!`
          : `Order simulasi ${isShop ? 'Jastip' : 'Ojek'} ${code} berhasil dikirim ke kurir ${targetCourier!.name}!`,
      );
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Gagal membuat simulasi order');
    } finally {
      setSimulating(false);
    }
  }

  async function onClearSimulationData() {
    const simOrders = orders.filter((o) => {
      const hay = `${o.customerWa ?? ''} ${o.customerName ?? ''} ${o.pickupAddress ?? ''} ${o.dropoffAddress ?? ''} ${o.note ?? ''}`.toLowerCase();
      return o.customerWa === '6281234567890' || hay.includes('simulasi');
    });
    if (
      !window.confirm(
        `Hapus ${simOrders.length} order simulasi, data tracking simulasi, dan pelanggan Budi (Simulasi)? Data order asli tidak akan terhapus.`,
      )
    ) {
      return;
    }
    setSimulating(true);
    try {
      const db = getFirebaseDb();
      for (const o of simOrders) {
        await deleteDoc(doc(db, 'orders', o.id));
        if (o.code) {
          await deleteDoc(doc(db, 'publicTracking', o.code)).catch(() => {});
        }
      }
      await deleteDoc(doc(db, 'customers', '6281234567890')).catch(() => {});
      setActionMsg(
        `Berhasil menghapus ${simOrders.length} order simulasi, tracking simulasi, dan pelanggan Budi (Simulasi).`,
      );
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Gagal menghapus data simulasi');
    } finally {
      setSimulating(false);
    }
  }

  async function saveCharterDetails(order: OrderDoc) {
    const fareNum = Math.max(0, Number(editCharterFare) || order.fare);
    const commission = calcCommission(fareNum, settings.commissionPercent);
    const shoppingTotal = order.shoppingTotal ?? 0;
    await updateDoc(doc(getFirebaseDb(), 'orders', order.id), {
      charterSchedule: editCharterSchedule.trim() || null,
      charterDuration: editCharterDuration.trim() || null,
      vehicleType: editCharterVehicle,
      fare: fareNum,
      commission,
      courierNet: fareNum - commission,
      payment: {
        ...order.payment,
        amount: fareNum + shoppingTotal,
      },
      updatedAt: serverTimestamp(),
    });
    setEditingCharterId(null);
    setActionMsg(`Detail carteran ${order.code} tersimpan — siap di-assign ke kurir!`);
  }

  async function assignCourier(order: OrderDoc, newCourierId: string) {
    if (newCourierId && busyCourierIds.has(newCourierId) && order.courierId !== newCourierId) {
      setActionMsg('Kurir tersebut sedang mengantar order lain. Pilih kurir yang Ready (Idle).');
      return;
    }
    const c = couriers.find((x) => x.id === newCourierId);
    const nextStatus: OrderStatus =
      order.status === 'WAITING_PAYMENT'
        ? 'WAITING_PAYMENT'
        : c
          ? 'ACCEPTED'
          : 'SEARCHING';
    await updateDoc(doc(getFirebaseDb(), 'orders', order.id), {
      courierId: c?.id ?? null,
      courierName: c?.name ?? null,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await syncPublicTracking({
      code: order.code,
      status: nextStatus,
      serviceType: order.serviceType,
      areaName: order.areaName,
      courierName: c?.name ?? null,
    });
  }

  async function confirmUpfrontQris(order: OrderDoc) {
    await updateDoc(doc(getFirebaseDb(), 'orders', order.id), {
      status: order.courierId ? 'ACCEPTED' : 'SEARCHING',
      payment: {
        ...order.payment,
        method: 'QRIS',
        status: 'PAID',
        markedBy: `admin:${user?.uid ?? ''}`,
        paidAt: serverTimestamp(),
      },
      updatedAt: serverTimestamp(),
    });
    setActionMsg(`Pembayaran QRIS awal ${order.code} ditandai LUNAS.`);
  }

  async function onSettle(order: OrderDoc) {
    try {
      await settleOrderToCourier(order.id);
      setActionMsg(`Saldo kurir untuk ${order.code} berhasil dicatat ke ledger.`);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Gagal mencatat saldo');
    }
  }

  async function cancelOrder(order: OrderDoc) {
    await updateDoc(doc(getFirebaseDb(), 'orders', order.id), {
      status: 'CANCELLED',
      updatedAt: serverTimestamp(),
    });
    await syncPublicTracking({
      code: order.code,
      status: 'CANCELLED',
      serviceType: order.serviceType,
      areaName: order.areaName,
      courierName: order.courierName ?? null,
    });

    // Kirim balasan WA otomatis via bot bahwa kurir sedang off / belum tersedia
    const base = (settings.waGatewayUrl ?? 'https://gastech-wa-webhook.vercel.app')
      .trim()
      .replace(/\/+$/, '');
    if (base && order.customerWa) {
      try {
        const idToken = await getFirebaseAuth().currentUser?.getIdToken();
        const res = await fetch(`${base}/api/wa-send`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken ?? ''}`,
          },
          body: JSON.stringify({ action: 'order-cancelled', orderId: order.id }),
        });
        if (res.ok) {
          setActionMsg(`Order ${order.code} dibatalkan & notifikasi WA kurir sedang off terkirim ke customer.`);
          return;
        }
      } catch {
        // Abaikan jika WA Gateway tidak terjangkau
      }
    }
    setActionMsg(`Order ${order.code} dibatalkan.`);
  }

  const filteredOrders = orders.filter((o) => {
    if (filter === 'ALL') return true;
    if (filter === 'COMPLETED') return o.status === 'COMPLETED';
    if (filter === 'CANCELLED') return o.status === 'CANCELLED';
    return o.status !== 'COMPLETED' && o.status !== 'CANCELLED';
  });

  return (
    <AdminShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#111111]">Order WhatsApp</h1>
          <p className="text-sm text-zinc-500">
            Input order cepat dari WA, kirim template pesan, dispatch kurir, dan pantau status realtime.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={simulating}
            onClick={() => void onSimulateOrder('WA_LEAD')}
            className="rounded-lg border border-green-600 bg-white px-3.5 py-2.5 text-sm font-semibold text-green-700 hover:bg-green-50 disabled:opacity-60"
          >
            {simulating ? 'Mengirim...' : 'Simulasi Chat WA Masuk'}
          </button>
          <button
            type="button"
            disabled={simulating}
            onClick={() => void onSimulateOrder('RIDE')}
            className="rounded-lg border border-[#111111] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#111111] hover:bg-zinc-100 disabled:opacity-60"
          >
            Simulasi Ojek
          </button>
          <button
            type="button"
            disabled={simulating}
            onClick={() => void onSimulateOrder('SHOP')}
            className="rounded-lg border border-[#d32f2f] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#d32f2f] hover:bg-red-50 disabled:opacity-60"
          >
            Simulasi Jastip
          </button>
          <button
            type="button"
            disabled={simulating}
            onClick={() => void onClearSimulationData()}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-zinc-700 hover:border-red-400 hover:bg-red-50 hover:text-[#d32f2f] disabled:opacity-60"
          >
            <Trash2 className="h-4 w-4" />
            Hapus Simulasi
          </button>
          <button
            onClick={() => setShowForm((v) => !v)}
            className="flex items-center gap-2 rounded-lg bg-[#d32f2f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#b71c1c]"
          >
            <Plus className="h-4 w-4" />
            Order Cepat Baru
          </button>
        </div>
      </div>

      {actionMsg && (
        <div className="mb-4 flex items-center justify-between rounded-lg bg-zinc-900 px-4 py-2.5 text-xs text-white">
          <span>{actionMsg}</span>
          <button onClick={() => setActionMsg('')} className="text-zinc-400 hover:text-white">
            Tutup
          </button>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={onCreateOrder}
          className="mb-6 space-y-4 rounded-xl border border-zinc-200 bg-white p-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-[#111111]">Form Order Cepat (dari WA)</h2>
            <span className="text-xs text-zinc-500">Tarif motor otomatis sesuai zona</span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              required
              placeholder="No WA Pelanggan (0812...) *"
              value={customerWa}
              onChange={(e) => setCustomerWa(e.target.value)}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
            <input
              placeholder="Nama Pelanggan"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
            <select
              value={serviceType}
              onChange={(e) => {
                const v = e.target.value as ServiceType;
                setServiceType(v);
                if (v === 'SHOP') setVehicleType('MOTOR');
              }}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            >
              <option value="RIDE">Ojek / Antar Penumpang</option>
              <option value="SEND">Kirim Barang</option>
              <option value="SHOP">Titip Beli (Makanan/Barang)</option>
              <option value="CHARTER">Carteran / Antar Jemput Sekolah</option>
            </select>
            <select
              value={vehicleType}
              onChange={(e) => setVehicleType(e.target.value as VehicleType)}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            >
              <option value="MOTOR">Motor (Rp10rb / Rp15rb)</option>
              <option value="CAR">Mobil (Custom)</option>
            </select>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-2 rounded-lg bg-zinc-50 p-3">
              <div className="text-xs font-semibold text-zinc-700">Titik Jemput</div>
              {places.length > 0 && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const p = places.find((x) => x.id === e.target.value);
                    if (p) {
                      setPickupAddress(p.address ? `${p.name} (${p.address})` : p.name);
                      setPickupCoord(`${p.lat}, ${p.lng}`);
                    }
                  }}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-700"
                >
                  <option value="">📍 Pilih cepat dari Daftar Toko/Tempat...</option>
                  {places.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              <input
                required
                placeholder="Alamat / patokan jemput *"
                value={pickupAddress}
                onChange={(e) => setPickupAddress(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Koordinat atau link Google Maps dari WA *"
                value={pickupCoord}
                onChange={(e) => setPickupCoord(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs"
              />
            </div>

            <div className="space-y-2 rounded-lg bg-zinc-50 p-3">
              <div className="text-xs font-semibold text-zinc-700">Titik Tujuan</div>
              {places.length > 0 && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const p = places.find((x) => x.id === e.target.value);
                    if (p) {
                      setDropoffAddress(p.address ? `${p.name} (${p.address})` : p.name);
                      setDropoffCoord(`${p.lat}, ${p.lng}`);
                    }
                  }}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-700"
                >
                  <option value="">📍 Pilih cepat dari Daftar Toko/Tempat...</option>
                  {places.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              <input
                required
                placeholder="Alamat / patokan tujuan *"
                value={dropoffAddress}
                onChange={(e) => setDropoffAddress(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Koordinat atau link Google Maps dari WA *"
                value={dropoffCoord}
                onChange={(e) => setDropoffCoord(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs"
              />
            </div>
          </div>

          {serviceType === 'SHOP' && (
            <div className="space-y-2 rounded-lg border border-zinc-200 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-700">Daftar Belanja (Titip Beli)</span>
                <button
                  type="button"
                  onClick={() => setItems([...items, { name: '', qty: 1, estPrice: 0 }])}
                  className="text-xs font-semibold text-[#d32f2f]"
                >
                  + Tambah Item
                </button>
              </div>
              {items.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2">
                  <input
                    placeholder="Nama makanan/barang"
                    value={it.name}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...it, name: e.target.value };
                      setItems(next);
                    }}
                    className="col-span-6 rounded border border-zinc-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    min={1}
                    placeholder="Qty"
                    value={it.qty}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...it, qty: Number(e.target.value) };
                      setItems(next);
                    }}
                    className="col-span-2 rounded border border-zinc-300 px-2 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    placeholder="Est. harga"
                    value={it.estPrice || ''}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...it, estPrice: Number(e.target.value) };
                      setItems(next);
                    }}
                    className="col-span-3 rounded border border-zinc-300 px-2 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setItems(items.filter((_, i) => i !== idx))}
                    className="col-span-1 flex items-center justify-center text-zinc-400 hover:text-[#d32f2f]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <select
              value={paymentTiming}
              onChange={(e) => setPaymentTiming(e.target.value as PaymentTiming)}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            >
              <option value="ON_DELIVERY">Bayar Belakangan (QRIS / Cash)</option>
              <option value="UPFRONT">Bayar di Awal (QRIS)</option>
            </select>

            <input
              type="number"
              min={0}
              required={vehicleType === 'CAR'}
              placeholder={vehicleType === 'CAR' ? 'Tarif Mobil Custom *' : 'Override Ongkos (opsional)'}
              value={customFare}
              onChange={(e) => setCustomFare(e.target.value)}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />

            <select
              value={courierId}
              onChange={(e) => setCourierId(e.target.value)}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            >
              <option value="">-- Pilih Kurir (atau nanti) --</option>
              {availableCouriers.map((c) => (
                <option key={c.id} value={c.id}>
                  {isCourierTrulyOnline(c) ? '🟢 ' : '⚪ '}
                  {c.name} ({c.plate || '-'})
                </option>
              ))}
            </select>

            <input
              placeholder="Catatan tambahan (opsional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>

          {serviceType === 'CHARTER' && (
            <div className="grid gap-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-indigo-900">
                  Jadwal Carteran / Antar Jemput
                </label>
                <input
                  placeholder="Contoh: Senin–Sabtu, 06:30 & 13:00"
                  value={charterSchedule}
                  onChange={(e) => setCharterSchedule(e.target.value)}
                  className="w-full rounded-lg border border-indigo-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-indigo-900">
                  Berapa Lama / Durasi Carteran
                </label>
                <input
                  placeholder="Contoh: 1 Bulan (1–30 Jan) / 1 Minggu / Harian"
                  value={charterDuration}
                  onChange={(e) => setCharterDuration(e.target.value)}
                  className="w-full rounded-lg border border-indigo-300 bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}

          {previewQuote && !('error' in previewQuote) ? (
            <div className="flex flex-wrap items-center gap-4 rounded-lg bg-zinc-900 px-4 py-3 text-xs text-white">
              <span>
                Wilayah: <strong>{previewQuote.areaName}</strong> ({ZONE_CLASS_LABEL[previewQuote.zoneClass]})
              </span>
              <span>
                Ongkos: <strong className="text-red-400">{rupiah(previewQuote.fare)}</strong>
              </span>
              {previewQuote.shoppingTotal > 0 && (
                <span>
                  Belanja: <strong>{rupiah(previewQuote.shoppingTotal)}</strong>
                </span>
              )}
              <span>
                Komisi {settings.commissionPercent}%: <strong>{rupiah(previewQuote.commission)}</strong>
              </span>
              <span>
                Bersih Kurir: <strong>{rupiah(previewQuote.courierNet)}</strong>
              </span>
            </div>
          ) : previewQuote && 'error' in previewQuote ? (
            <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-[#d32f2f]">
              {previewQuote.error}
            </div>
          ) : null}

          {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-[#d32f2f]">{error}</div>}

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#d32f2f] px-5 py-2 text-sm font-semibold text-white hover:bg-[#b71c1c] disabled:opacity-60"
            >
              {busy ? 'Menyimpan...' : 'Buat Order'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-sm"
            >
              Batal
            </button>
          </div>
        </form>
      )}

      {/* Filter tab */}
      <div className="mb-4 flex gap-2">
        {(
          [
            ['ACTIVE', 'Aktif'],
            ['COMPLETED', 'Selesai'],
            ['CANCELLED', 'Batal'],
            ['ALL', 'Semua'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
              filter === key
                ? 'bg-[#111111] text-white'
                : 'border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Daftar Order Realtime */}
      <div className="space-y-3">
        {filteredOrders.length === 0 && (
          <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-400">
            Belum ada order pada kategori ini.
          </div>
        )}
        {filteredOrders.map((o) => {
          const assignedCourier = couriers.find((c) => c.id === o.courierId);
          const isPaid = o.payment?.status === 'PAID';
          const markedByCourier = o.payment?.markedBy?.startsWith('courier:');

          return (
            <div key={o.id} className="rounded-xl border border-zinc-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#111111]">{o.code}</span>
                    <span className="rounded-full bg-zinc-900 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                      {STATUS_LABEL[o.status] ?? o.status}
                    </span>
                    <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium text-zinc-700">
                      {SERVICE_LABEL[o.serviceType]} • {o.vehicleType === 'CAR' ? 'Mobil' : 'Motor'}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        isPaid ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {isPaid
                        ? `LUNAS (${o.payment.method})`
                        : o.payment.timing === 'UPFRONT'
                          ? `Menunggu QRIS Awal (+${o.payment.uniqueCode})`
                          : 'Bayar Belakangan'}
                    </span>
                    {markedByCourier && !o.settled && (
                      <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-[#d32f2f]">
                        Kurir menandai SUDAH BAYAR!
                      </span>
                    )}
                    {o.payment?.flagged && (
                      <span className="flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                        <AlertTriangle className="h-3 w-3" /> Bermasalah
                      </span>
                    )}
                  </div>

                  <div className="mt-2 text-sm text-zinc-800">
                    <strong>{o.customerName}</strong> ({o.customerWa}) • {o.areaName}
                  </div>
                  <div className="mt-1 text-xs text-zinc-600">
                    Jemput: <strong>{o.pickupAddress}</strong> → Tujuan:{' '}
                    <strong>{o.dropoffAddress}</strong>
                  </div>
                  {o.note && (
                    <div className="mt-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
                      <strong>Penjelasan Pesanan:</strong> {o.note}
                    </div>
                  )}
                  {o.serviceType === 'CHARTER' && (
                    <div className="mt-2 rounded-xl border border-indigo-200 bg-indigo-50/70 p-2.5 text-xs text-indigo-950">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold">🎓 Detail Carteran / Antar Jemput Sekolah</span>
                        <div className="flex items-center gap-1.5">
                          {o.status === 'PENDING_ADMIN' && (
                            <a
                              href={`https://wa.me/${normalizePhone(o.customerWa)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                            >
                              <MessageCircle className="h-3 w-3" /> Chat WA Customer
                            </a>
                          )}
                          {o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && (
                            <button
                              type="button"
                              onClick={() => {
                                if (editingCharterId === o.id) {
                                  setEditingCharterId(null);
                                } else {
                                  setEditingCharterId(o.id);
                                  setEditCharterSchedule(o.charterSchedule ?? '');
                                  setEditCharterDuration(o.charterDuration ?? '');
                                  setEditCharterVehicle(o.vehicleType);
                                  setEditCharterFare(String(o.fare ?? 0));
                                }
                              }}
                              className="rounded-md border border-indigo-300 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                            >
                              {editingCharterId === o.id ? 'Tutup' : 'Atur Jadwal & Durasi'}
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="mt-1.5 space-y-0.5 text-indigo-900">
                        <div>
                          <strong>Jadwal:</strong>{' '}
                          {o.charterSchedule || (
                            <span className="italic text-indigo-600">Belum diisi (konfirmasi via WA)</span>
                          )}
                        </div>
                        <div>
                          <strong>Lama Carteran:</strong>{' '}
                          {o.charterDuration || (
                            <span className="italic text-indigo-600">Belum diisi</span>
                          )}
                        </div>
                      </div>

                      {editingCharterId === o.id && (
                        <div className="mt-2.5 grid gap-2 border-t border-indigo-200 pt-2.5 sm:grid-cols-2">
                          <input
                            placeholder="Jadwal (mis: Senin–Sabtu 06:30 & 13:00)"
                            value={editCharterSchedule}
                            onChange={(e) => setEditCharterSchedule(e.target.value)}
                            className="rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                          <input
                            placeholder="Lama carteran (mis: 1 Bulan / 1 Minggu)"
                            value={editCharterDuration}
                            onChange={(e) => setEditCharterDuration(e.target.value)}
                            className="rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                          <select
                            value={editCharterVehicle}
                            onChange={(e) => setEditCharterVehicle(e.target.value as VehicleType)}
                            className="rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-xs"
                          >
                            <option value="MOTOR">Kendaraan: Motor</option>
                            <option value="CAR">Kendaraan: Mobil</option>
                          </select>
                          <div className="flex gap-1.5">
                            <input
                              type="number"
                              min={0}
                              placeholder="Tarif kesepakatan (Rp)"
                              value={editCharterFare}
                              onChange={(e) => setEditCharterFare(e.target.value)}
                              className="w-full rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => void saveCharterDetails(o)}
                              className="shrink-0 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800"
                            >
                              Simpan
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  {o.items && o.items.length > 0 && (
                    <div className="mt-1 text-xs text-zinc-500">
                      Belanja: {o.items.map((i) => `${i.name} x${i.qty}`).join(', ')} (
                      {rupiah(o.shoppingTotal)})
                    </div>
                  )}
                  {o.photos && o.photos.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {o.photos.map((url, idx) => (
                        <a
                          key={idx}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="overflow-hidden rounded-lg border border-zinc-200"
                        >
                          <img src={url} alt={`Bukti ${idx + 1}`} className="h-14 w-14 object-cover" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                <div className="text-right">
                  <div className="text-lg font-bold text-[#d32f2f]">
                    {rupiah(o.payment?.amount ?? o.fare)}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Ongkos {rupiah(o.fare)} • Komisi {rupiah(o.commission)}
                  </div>
                </div>
              </div>

              {/* Panel Mencari Kurir Ready (Idle) + Share WA Customer ke Kurir */}
              {o.status === 'SEARCHING' && (() => {
                const onlineMatching = couriers.filter(
                  (c) =>
                    c.status === 'ACTIVE' &&
                    isCourierTrulyOnline(c) &&
                    c.vehicleType === o.vehicleType,
                );
                const readyCouriers = onlineMatching.filter((c) => !busyCourierIds.has(c.id));
                const busyCount = onlineMatching.length - readyCouriers.length;
                const customerWaLink = `https://wa.me/${normalizePhone(o.customerWa)}`;
                const dispatchMsg = [
                  `*ORDERAN MASUK GASTECH (${o.code})* 🛵`,
                  ``,
                  `• Layanan: *${SERVICE_LABEL[o.serviceType]}* (${o.vehicleType === 'CAR' ? 'Mobil' : 'Motor'})`,
                  `• Pelanggan: *${o.customerName}*`,
                  ...(o.note ? [`• Detail Pesanan: ${o.note}`] : []),
                  ``,
                  `Silakan buka *APK GasTech Kurir* untuk menerima order dan chat pelanggan langsung dari dalam aplikasi!`,
                ].join('\n');

                return (
                  <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-emerald-900">
                        🟢 Kurir Idle / Ready ({readyCouriers.length} {o.vehicleType === 'CAR' ? 'Mobil' : 'Motor'} siap
                        {busyCount > 0 ? ` • ${busyCount} sedang antar` : ''})
                      </div>
                      <a
                        href={customerWaLink}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        <MessageCircle className="h-3 w-3" /> Chat WA Customer
                      </a>
                    </div>
                    {readyCouriers.length === 0 ? (
                      <p className="mt-1.5 text-[11px] text-emerald-800">
                        Belum ada kurir {o.vehicleType === 'CAR' ? 'Mobil' : 'Motor'} yang online saat ini. Order otomatis muncul di APK begitu ada kurir online.
                      </p>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {readyCouriers.map((c) => (
                          <a
                            key={c.id}
                            href={buildWaLink(c.phone, dispatchMsg)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                          >
                            <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                            Share ke {c.name}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Aksi cepat: Dispatch, Template WA, Pembayaran */}
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3">
                {o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && (
                  <select
                    value={o.courierId ?? ''}
                    onChange={(e) => void assignCourier(o, e.target.value)}
                    className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs"
                  >
                    <option value="">-- Assign Kurir --</option>
                    {couriers
                      .filter((c) => c.status === 'ACTIVE' && c.vehicleType === o.vehicleType)
                      .map((c) => {
                        const isBusy = busyCourierIds.has(c.id) && o.courierId !== c.id;
                        const trulyOnline = isCourierTrulyOnline(c);
                        return (
                          <option key={c.id} value={c.id} disabled={isBusy}>
                            {isBusy ? '🟠 Sibuk • ' : trulyOnline ? '🟢 Ready • ' : '⚪ '}
                            {c.name} ({c.plate || '-'})
                          </option>
                        );
                      })}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const nota = [
                      `*NOTA DIGITAL GASTECH*`,
                      `Kode: ${o.code}`,
                      `Pelanggan: ${o.customerName}`,
                      `Layanan: ${SERVICE_LABEL[o.serviceType]} (${o.vehicleType === 'CAR' ? 'Mobil' : 'Motor'})`,
                      `Jemput: ${o.pickupAddress}`,
                      `Tujuan: ${o.dropoffAddress}`,
                      `Ongkos: ${rupiah(o.fare)}`,
                      ...(o.shoppingTotal > 0 ? [`Belanja Jastip: ${rupiah(o.shoppingTotal)}`] : []),
                      `Total: *${rupiah(o.payment?.amount ?? o.fare)}*`,
                      `Pembayaran: ${o.payment?.status === 'PAID' ? `LUNAS (${o.payment.method})` : 'Belum Lunas'}`,
                      `Kurir: ${o.courierName ?? '-'}`,
                      `Lacak: https://gastech.my.id/track?code=${o.code}`,
                    ].join('\n');
                    navigator.clipboard?.writeText(nota);
                    setActionMsg(`Nota digital ${o.code} disalin — siap tempel ke WhatsApp!`);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  Salin Nota
                </button>

                <a
                  href={`/track?code=${o.code}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  Tracking ↗
                </a>

                <a
                  href={buildWaLink(o.customerWa, waQuoteTemplate(o))}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-green-600 px-2.5 py-1.5 text-xs font-semibold text-green-700 hover:bg-green-50"
                >
                  <MessageCircle className="h-3.5 w-3.5" /> WA Tarif
                </a>

                {assignedCourier && (
                  <a
                    href={buildWaLink(o.customerWa, waCourierAssignedTemplate(o, assignedCourier))}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-green-600 px-2.5 py-1.5 text-xs font-semibold text-green-700 hover:bg-green-50"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> WA Info Kurir
                  </a>
                )}

                {o.status === 'COMPLETED' && (
                  <a
                    href={buildWaLink(o.customerWa, waCompletedTemplate(o))}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-green-600 px-2.5 py-1.5 text-xs font-semibold text-green-700 hover:bg-green-50"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> WA Selesai
                  </a>
                )}

                {o.payment?.timing === 'UPFRONT' && !isPaid && o.status !== 'CANCELLED' && (
                  <button
                    onClick={() => void confirmUpfrontQris(o)}
                    className="inline-flex items-center gap-1 rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-700"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Tandai Lunas QRIS
                  </button>
                )}

                {isPaid && o.courierId && !o.settled && o.status === 'COMPLETED' && (
                  <button
                    onClick={() => void onSettle(o)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#d32f2f] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#b71c1c]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Catat Saldo Kurir ({settings.commissionPercent}%)
                  </button>
                )}

                {o.settled && (
                  <span className="text-xs font-medium text-green-700">✓ Saldo kurir tercatat</span>
                )}

                {o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && (
                  <button
                    onClick={() => void cancelOrder(o)}
                    className="ml-auto inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs text-zinc-600 hover:bg-red-50 hover:text-[#d32f2f]"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Batalkan
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </AdminShell>
  );
}
