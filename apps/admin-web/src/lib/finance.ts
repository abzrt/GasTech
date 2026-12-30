import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  type Timestamp,
} from 'firebase/firestore';
import { getFirebaseDb } from './firebase';

export type WithdrawalStatus = 'REQUESTED' | 'PAID' | 'REJECTED';

export interface WithdrawalDoc {
  id: string;
  courierId: string;
  courierName: string;
  amount: number;
  destination: string;
  status: WithdrawalStatus;
  transferProofUrl?: string | null;
  note?: string | null;
  createdAt?: Timestamp;
  processedAt?: Timestamp | null;
  processedBy?: string | null;
}

export interface LedgerDoc {
  id: string;
  courierId: string;
  type: string;
  amount: number;
  balanceAfter?: number;
  orderId?: string | null;
  withdrawalId?: string | null;
  note?: string | null;
  createdAt?: Timestamp;
}

export const LEDGER_TYPE_LABEL: Record<string, string> = {
  ORDER_EARNING: 'Pendapatan QRIS',
  COMMISSION: 'Komisi Cash',
  SHOPPING_REIMBURSE: 'Ganti Belanja',
  WITHDRAWAL: 'Tarik Saldo',
  DEPOSIT: 'Setoran Kurir',
  ADJUSTMENT: 'Penyesuaian',
};

/**
 * Setujui permintaan tarik saldo kurir secara atomik:
 * potong saldo kurir, catat ledger WITHDRAWAL, dan tandai PAID.
 */
export async function approveWithdrawal(
  withdrawalId: string,
  adminUid: string,
  transferProofUrl?: string,
  note?: string,
): Promise<void> {
  const db = getFirebaseDb();
  await runTransaction(db, async (tx) => {
    const wRef = doc(db, 'withdrawals', withdrawalId);
    const wSnap = await tx.get(wRef);
    if (!wSnap.exists()) throw new Error('Permintaan tarik saldo tidak ditemukan');
    const w = wSnap.data() as Omit<WithdrawalDoc, 'id'>;
    if (w.status !== 'REQUESTED') throw new Error('Permintaan ini sudah diproses sebelumnya');

    const cRef = doc(db, 'couriers', w.courierId);
    const cSnap = await tx.get(cRef);
    if (!cSnap.exists()) throw new Error('Data kurir tidak ditemukan');

    const currentBalance = Number(cSnap.data().balance ?? 0);
    if (currentBalance < w.amount) {
      throw new Error('Saldo kurir tidak mencukupi untuk nominal penarikan ini');
    }

    const balanceAfter = currentBalance - w.amount;
    tx.update(cRef, { balance: balanceAfter, updatedAt: serverTimestamp() });

    const ledgerRef = doc(collection(db, 'ledger'));
    tx.set(ledgerRef, {
      courierId: w.courierId,
      type: 'WITHDRAWAL',
      amount: -w.amount,
      balanceAfter,
      withdrawalId,
      note: note?.trim() || `Pencairan ke ${w.destination}`,
      createdAt: serverTimestamp(),
    });

    tx.update(wRef, {
      status: 'PAID',
      transferProofUrl: transferProofUrl?.trim() || null,
      note: note?.trim() || null,
      processedAt: serverTimestamp(),
      processedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
  });
}

/** Tolak permintaan tarik saldo kurir (saldo tidak berubah). */
export async function rejectWithdrawal(
  withdrawalId: string,
  adminUid: string,
  note: string,
): Promise<void> {
  const db = getFirebaseDb();
  await runTransaction(db, async (tx) => {
    const wRef = doc(db, 'withdrawals', withdrawalId);
    const wSnap = await tx.get(wRef);
    if (!wSnap.exists()) throw new Error('Permintaan tidak ditemukan');
    if (wSnap.data().status !== 'REQUESTED') throw new Error('Permintaan sudah diproses');

    tx.update(wRef, {
      status: 'REJECTED',
      note: note.trim() || 'Ditolak admin',
      processedAt: serverTimestamp(),
      processedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
  });
}

/** Catat setoran kurir (misalnya untuk melunasi saldo minus dari order Cash). */
export async function recordCourierDeposit(
  courierId: string,
  amount: number,
  note?: string,
  courierMinBalance = -20000,
): Promise<void> {
  const cleanAmount = Math.round(amount);
  if (cleanAmount <= 0) throw new Error('Nominal setoran harus lebih dari 0');
  const minLimit = courierMinBalance > 0 ? -courierMinBalance : courierMinBalance;

  const db = getFirebaseDb();
  const runDeposit = async (autoOnline: boolean) => {
    await runTransaction(db, async (tx) => {
      const cRef = doc(db, 'couriers', courierId);
      const cSnap = await tx.get(cRef);
      if (!cSnap.exists()) throw new Error('Kurir tidak ditemukan');

      const cData = cSnap.data();
      const currentBalance = Number(cData.balance ?? 0);
      const balanceAfter = currentBalance + cleanAmount;
      const shouldTurnOnline =
        autoOnline &&
        cData.status === 'ACTIVE' &&
        balanceAfter >= minLimit &&
        cData.isOnline !== true;

      tx.update(cRef, {
        balance: balanceAfter,
        ...(shouldTurnOnline
          ? { isOnline: true, lastSeenAt: serverTimestamp() }
          : {}),
        updatedAt: serverTimestamp(),
      });

      const ledgerRef = doc(collection(db, 'ledger'));
      tx.set(ledgerRef, {
        courierId,
        type: 'DEPOSIT',
        amount: cleanAmount,
        balanceAfter,
        note: note?.trim() || 'Setoran saldo kurir ke admin',
        createdAt: serverTimestamp(),
      });
    });
  };

  try {
    await runDeposit(true);
  } catch {
    // Fallback jika role FINANCE hanya diizinkan update balance & updatedAt
    await runDeposit(false);
  }
}
