'use client';

import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { Download, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { useAuth } from '@/lib/auth';
import { downloadCsv } from '@/lib/csv';
import { getFirebaseDb } from '@/lib/firebase';
import { rupiah } from '@/lib/geo';
import { settleOrderToCourier, type OrderDoc } from '@/lib/orders';

export default function PaymentsPage() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    const db = getFirebaseDb();
    return onSnapshot(query(collection(db, 'orders'), orderBy('createdAt', 'desc')), (snap) =>
      setOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrderDoc, 'id'>) }))),
    );
  }, []);

  const paidOrders = orders.filter((o) => o.payment?.status === 'PAID');
  const totalQris = paidOrders
    .filter((o) => o.payment.method === 'QRIS')
    .reduce((s, o) => s + (o.payment.amount ?? 0), 0);
  const totalCash = paidOrders
    .filter((o) => o.payment.method === 'CASH')
    .reduce((s, o) => s + (o.payment.amount ?? 0), 0);
  const totalCommission = paidOrders.reduce((s, o) => s + (o.commission ?? 0), 0);
  const flaggedCount = orders.filter((o) => o.payment?.flagged).length;

  async function confirmUpfront(o: OrderDoc) {
    await updateDoc(doc(getFirebaseDb(), 'orders', o.id), {
      status: o.courierId ? 'ACCEPTED' : 'SEARCHING',
      payment: {
        ...o.payment,
        method: 'QRIS',
        status: 'PAID',
        markedBy: `admin:${user?.uid ?? ''}`,
        paidAt: serverTimestamp(),
      },
      updatedAt: serverTimestamp(),
    });
    setMsg(`QRIS Awal ${o.code} ditandai LUNAS.`);
  }

  async function onSettle(o: OrderDoc) {
    try {
      await settleOrderToCourier(o.id);
      setMsg(`Ledger saldo kurir untuk ${o.code} berhasil dicatat.`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Gagal mencatat saldo');
    }
  }

  async function toggleFlag(o: OrderDoc) {
    const flagged = !o.payment.flagged;
    await updateDoc(doc(getFirebaseDb(), 'orders', o.id), {
      payment: {
        ...o.payment,
        flagged,
        flagNote: flagged ? 'Perlu pengecekan mutasi / kas' : null,
      },
      updatedAt: serverTimestamp(),
    });
  }

  return (
    <AdminShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#111111]">Pembayaran Realtime</h1>
          <p className="text-sm text-zinc-500">
            Pantau konfirmasi &ldquo;Sudah Bayar&rdquo; dari kurir (QRIS/Cash), verifikasi QRIS awal,
            dan catat saldo kurir (komisi 10%).
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            downloadCsv(
              `gastech-pembayaran-${new Date().toISOString().slice(0, 10)}.csv`,
              ['Kode', 'Pelanggan', 'Kurir', 'Layanan', 'Opsi', 'Metode', 'Nominal', 'Komisi', 'Status', 'Ledger'],
              orders.map((o) => [
                o.code,
                o.customerName,
                o.courierName ?? '-',
                o.serviceType,
                o.payment?.timing,
                o.payment?.method ?? '-',
                o.payment?.amount ?? o.fare,
                o.commission,
                o.payment?.status,
                o.settled ? 'Tercatat' : 'Belum',
              ]),
            )
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:bg-zinc-50"
        >
          <Download className="h-3.5 w-3.5" /> Export Excel (CSV)
        </button>
      </div>

      {msg && (
        <div className="mb-4 flex items-center justify-between rounded-lg bg-zinc-900 px-4 py-2.5 text-xs text-white">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="text-zinc-400 hover:text-white">
            Tutup
          </button>
        </div>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard label="Total Lunas QRIS" value={rupiah(totalQris)} />
        <SummaryCard label="Total Lunas Cash" value={rupiah(totalCash)} />
        <SummaryCard label="Total Komisi (10%)" value={rupiah(totalCommission)} accent />
        <SummaryCard label="Bermasalah" value={`${flaggedCount} order`} />
      </div>

      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-3">Order</th>
              <th className="px-4 py-3">Kurir</th>
              <th className="px-4 py-3">Opsi & Metode</th>
              <th className="px-4 py-3">Nominal</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {orders.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-zinc-400">
                  Belum ada transaksi.
                </td>
              </tr>
            )}
            {orders.map((o) => {
              const isPaid = o.payment?.status === 'PAID';
              const byCourier = o.payment?.markedBy?.startsWith('courier:');
              return (
                <tr key={o.id} className={o.payment?.flagged ? 'bg-red-50/50' : ''}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#111111]">{o.code}</div>
                    <div className="text-xs text-zinc-500">{o.customerName}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-zinc-700">{o.courierName ?? '-'}</td>
                  <td className="px-4 py-3 text-xs">
                    <div>{o.payment?.timing === 'UPFRONT' ? 'Bayar di Awal' : 'Bayar Belakangan'}</div>
                    <div className="font-semibold text-[#111111]">
                      {o.payment?.method ?? '-'}
                      {o.payment?.uniqueCode ? ` (kode +${o.payment.uniqueCode})` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-bold text-[#111111]">
                      {rupiah((o.payment?.amount ?? 0) + (o.payment?.uniqueCode ?? 0))}
                    </div>
                    <div className="text-[11px] text-zinc-500">Komisi {rupiah(o.commission ?? 0)}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span
                      className={`inline-block rounded-full px-2.5 py-0.5 font-semibold ${
                        isPaid ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {isPaid ? 'LUNAS' : 'PENDING'}
                    </span>
                    {byCourier && (
                      <div className="mt-1 text-[11px] font-medium text-[#d32f2f]">
                        Ditandai kurir
                      </div>
                    )}
                    {o.settled && <div className="mt-1 text-[11px] text-green-700">✓ Ledger OK</div>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {o.payment?.timing === 'UPFRONT' && !isPaid && o.status !== 'CANCELLED' && (
                        <button
                          onClick={() => void confirmUpfront(o)}
                          className="inline-flex items-center gap-1 rounded bg-green-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-green-700"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Lunas
                        </button>
                      )}
                      {isPaid && o.courierId && !o.settled && o.status === 'COMPLETED' && (
                        <button
                          onClick={() => void onSettle(o)}
                          className="rounded bg-[#d32f2f] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#b71c1c]"
                        >
                          Catat Saldo
                        </button>
                      )}
                      <button
                        onClick={() => void toggleFlag(o)}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-xs ${
                          o.payment?.flagged
                            ? 'border-[#d32f2f] bg-[#d32f2f] text-white'
                            : 'border-zinc-300 text-zinc-600 hover:bg-zinc-50'
                        }`}
                      >
                        <AlertTriangle className="h-3 w-3" />
                        {o.payment?.flagged ? 'Hapus Tanda' : 'Bermasalah'}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}

function SummaryCard({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-5">
      <div className="text-xs font-medium text-zinc-500">{label}</div>
      <div className={`mt-2 text-2xl font-bold ${accent ? 'text-[#d32f2f]' : 'text-[#111111]'}`}>
        {value}
      </div>
    </div>
  );
}
