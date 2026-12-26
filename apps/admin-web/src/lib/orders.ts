import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  type Timestamp,
} from 'firebase/firestore';
import { getFirebaseDb } from './firebase';
import { normalizePhone, rupiah } from './geo';

export type ServiceType = 'RIDE' | 'SEND' | 'SHOP' | 'CHARTER';
export type VehicleType = 'MOTOR' | 'CAR';
export type ZoneClass = 'CITY' | 'OUTSIDE' | 'CUSTOM';
export type OrderStatus =
  | 'PENDING_ADMIN'
  | 'WAITING_PAYMENT'
  | 'SEARCHING'
  | 'ACCEPTED'
  | 'AT_PICKUP'
  | 'ON_TRIP'
  | 'ARRIVED'
  | 'COMPLETED'
  | 'CANCELLED';

export type PaymentTiming = 'UPFRONT' | 'ON_DELIVERY';
export type PaymentMethod = 'QRIS' | 'CASH';

export interface ShoppingItem {
  name: string;
  qty: number;
  estPrice: number;
}

export interface OrderPayment {
  timing: PaymentTiming;
  method: PaymentMethod | null;
  qrisOwner?: 'COURIER' | 'ADMIN' | null;
  amount: number;
  uniqueCode: number;
  status: 'PENDING' | 'PAID';
  markedBy: string | null;
  paidAt: Timestamp | null;
  flagged: boolean;
  flagNote: string | null;
}

export interface OrderDoc {
  id: string;
  code: string;
  serviceType: ServiceType;
  vehicleType: VehicleType;
  status: OrderStatus;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffAddress: string;
  dropoffLat: number;
  dropoffLng: number;
  distanceKm: number;
  zoneClass: ZoneClass;
  fare: number;
  shoppingTotal: number;
  commission: number;
  courierNet: number;
  note: string | null;
  charterSchedule?: string | null;
  charterDuration?: string | null;
  customerWa: string;
  customerName: string;
  courierId: string | null;
  courierName: string | null;
  areaId: string;
  areaName: string;
  payment: OrderPayment;
  items: ShoppingItem[];
  photos?: string[];
  settled?: boolean;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  completedAt?: Timestamp | null;
}

export const SERVICE_LABEL: Record<ServiceType, string> = {
  RIDE: 'Ojek / Antar Penumpang',
  SEND: 'Kirim Barang',
  SHOP: 'Titip Beli',
  CHARTER: 'Carteran / Antar Jemput Sekolah',
};

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING_ADMIN: 'Konfirmasi Admin (Carteran)',
  WAITING_PAYMENT: 'Menunggu Bayar Awal',
  SEARCHING: 'Cari Kurir',
  ACCEPTED: 'Kurir Menuju Jemput',
  AT_PICKUP: 'Tiba di Jemput',
  ON_TRIP: 'Dalam Perjalanan',
  ARRIVED: 'Sampai Tujuan',
  COMPLETED: 'Selesai',
  CANCELLED: 'Dibatalkan',
};

export function generateOrderCode(): string {
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `GT-${rand}`;
}

export function generateUniqueCode(): number {
  return Math.floor(11 + Math.random() * 189);
}

export function buildWaLink(waNumber: string, text: string): string {
  const phone = normalizePhone(waNumber);
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

export function waQuoteTemplate(order: OrderDoc): string {
  const lines = [
    `Halo Kak ${order.customerName || ''}, berikut rincian pesanan *GasTech* (${order.code}):`,
    ``,
    `• Layanan: *${SERVICE_LABEL[order.serviceType]}* (${order.vehicleType === 'CAR' ? 'Mobil' : 'Motor'})`,
    `• Jemput: ${order.pickupAddress}`,
    `• Tujuan: ${order.dropoffAddress}`,
    `• Ongkos: *${rupiah(order.fare)}*`,
  ];
  if (order.shoppingTotal > 0) {
    lines.push(`• Estimasi Belanja: ${rupiah(order.shoppingTotal)}`);
  }
  if (order.payment.timing === 'UPFRONT') {
    const total = order.payment.amount + order.payment.uniqueCode;
    lines.push(
      `• Total Bayar Awal (QRIS + kode unik): *${rupiah(total)}*`,
      ``,
      `Silakan transfer via QRIS GasTech lalu kirim bukti bayar agar kurir segera berangkat ya Kak.`,
    );
  } else {
    lines.push(
      `• Total Bayar di Tujuan (QRIS / Cash): *${rupiah(order.payment.amount)}*`,
      ``,
      `Apakah pesanan sudah sesuai untuk langsung kami carikan kurir?`,
    );
  }
  return lines.join('\n');
}

export function waCourierAssignedTemplate(
  order: OrderDoc,
  courier: { name: string; phone: string; vehicleName?: string; plate?: string },
): string {
  return [
    `Kurir *GasTech* sudah ditugaskan untuk pesanan *${order.code}*!`,
    ``,
    `• Nama Kurir: *${courier.name}*`,
    `• Kendaraan: ${courier.vehicleName || '-'} (${courier.plate || '-'})`,
    `• No HP/WA: ${courier.phone}`,
    `• Lacak status: https://gastech.my.id/track?code=${order.code}`,
    ``,
    `Kurir sedang menuju lokasi penjemputan. Terima kasih sudah menggunakan GasTech (gastech.my.id).`,
  ].join('\n');
}

export function waCompletedTemplate(order: OrderDoc): string {
  return [
    `Terima kasih Kak ${order.customerName || ''}! Pesanan *GasTech* (${order.code}) telah selesai.`,
    `Total dibayar: *${rupiah(order.payment.amount)}* (${order.payment.method ?? '-'}).`,
    ``,
    `Butuh antar lagi? Chat kami kapan saja di WA ini. — *GasTech Nunukan*`,
  ].join('\n');
}

/** Sinkronkan status non-PII ke koleksi publicTracking/{code} untuk link tracking pelanggan. */
export async function syncPublicTracking(info: {
  code: string;
  status: OrderStatus;
  serviceType: ServiceType;
  areaName: string;
  courierId?: string | null;
  courierName?: string | null;
  courierPlate?: string | null;
  courierPhotoUrl?: string | null;
  courierLat?: number | null;
  courierLng?: number | null;
}) {
  try {
    await setDoc(
      doc(getFirebaseDb(), 'publicTracking', info.code),
      {
        code: info.code,
        status: info.status,
        serviceType: info.serviceType,
        areaName: info.areaName,
        ...(info.courierId !== undefined ? { courierId: info.courierId } : {}),
        courierName: info.courierName ?? null,
        ...(info.courierPlate !== undefined ? { courierPlate: info.courierPlate } : {}),
        ...(info.courierPhotoUrl !== undefined ? { courierPhotoUrl: info.courierPhotoUrl } : {}),
        ...(info.courierLat !== undefined ? { courierLat: info.courierLat } : {}),
        ...(info.courierLng !== undefined ? { courierLng: info.courierLng } : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch {
    // Abaikan jika gagal mirror agar tidak memblokir alur utama
  }
}

/**
 * Catat hasil order yang sudah LUNAS ke saldo kurir & ledger secara atomik.
 * - QRIS: saldo kurir += (fare - commission) + shoppingTotal
 * - CASH: saldo kurir -= commission (kurir pegang uang tunai)
 */
export async function settleOrderToCourier(orderId: string): Promise<void> {
  const db = getFirebaseDb();
  await runTransaction(db, async (tx) => {
    const orderRef = doc(db, 'orders', orderId);
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists()) throw new Error('Order tidak ditemukan');
    const order = orderSnap.data() as Omit<OrderDoc, 'id'>;

    if (order.settled) return;
    if (!order.courierId) throw new Error('Order belum memiliki kurir');
    if (order.payment?.status !== 'PAID' || !order.payment?.method) {
      throw new Error('Pembayaran belum berstatus LUNAS');
    }

    const courierRef = doc(db, 'couriers', order.courierId);
    const courierSnap = await tx.get(courierRef);
    if (!courierSnap.exists()) throw new Error('Data kurir tidak ditemukan');

    const currentBalance = Number(courierSnap.data().balance ?? 0);
    const fare = Math.round(order.fare ?? 0);
    const commission = Math.round(order.commission ?? 0);
    const shopping = Math.round(order.shoppingTotal ?? 0);

    let delta = 0;
    let type = 'ORDER_EARNING';
    let note = '';

    if (order.payment.method === 'QRIS' && order.payment.qrisOwner !== 'COURIER') {
      delta = fare - commission + shopping;
      type = 'ORDER_EARNING';
      note =
        shopping > 0
          ? `Order ${order.code} (QRIS Admin): bersih ongkos + ganti belanja ${rupiah(shopping)}`
          : `Order ${order.code} (QRIS Admin): bersih ongkos`;
    } else if (order.payment.method === 'QRIS' && order.payment.qrisOwner === 'COURIER') {
      delta = -commission;
      type = 'COMMISSION';
      note = `Order ${order.code} (QRIS Kurir): potongan komisi ${rupiah(commission)}`;
    } else {
      delta = -commission;
      type = 'COMMISSION';
      note = `Order ${order.code} (Cash): potongan komisi ${rupiah(commission)}`;
    }

    const balanceAfter = currentBalance + delta;

    tx.update(courierRef, {
      balance: balanceAfter,
      updatedAt: serverTimestamp(),
    });

    if (delta !== 0) {
      const ledgerRef = doc(collection(db, 'ledger'));
      tx.set(ledgerRef, {
        courierId: order.courierId,
        type,
        amount: delta,
        balanceAfter,
        orderId,
        note,
        createdAt: serverTimestamp(),
      });
    }

    tx.update(orderRef, {
      settled: true,
      updatedAt: serverTimestamp(),
    });
  });
}
