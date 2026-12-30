'use client';

import { FormEvent, useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { CheckCircle2, XCircle, ArrowDownCircle, Download } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { useAuth } from '@/lib/auth';
import { downloadCsv } from '@/lib/csv';
import {
  approveWithdrawal,
  LEDGER_TYPE_LABEL,
  recordCourierDeposit,
  rejectWithdrawal,
  type LedgerDoc,
  type WithdrawalDoc,
} from '@/lib/finance';
import { getFirebaseDb } from '@/lib/firebase';
import { rupiah } from '@/lib/geo';
import { DEFAULT_SETTINGS, type AppSettings } from '@/lib/seed';

interface CourierBalance {
  id: string;
  name: string;
  phone: string;
  balance: number;
  status: string;
}

export default function FinancePage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'WITHDRAWALS' | 'BALANCES' | 'LEDGER'>('WITHDRAWALS');
  const [withdrawals, setWithdrawals] = useState<WithdrawalDoc[]>([]);
  const [couriers, setCouriers] = useState<CourierBalance[]>([]);
  const [ledger, setLedger] = useState<LedgerDoc[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [msg, setMsg] = useState('');

  // Form setoran kurir
  const [depositCourierId, setDepositCourierId] = useState('');
  const [depositAmount, setDepositAmount] = useState('');
  const [depositNote, setDepositNote] = useState('');

  useEffect(() => {
    const db = getFirebaseDb();
    const u1 = onSnapshot(
      query(collection(db, 'withdrawals'), orderBy('createdAt', 'desc')),
      (snap) =>
        setWithdrawals(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WithdrawalDoc, 'id'>) }))),
    );
    const u2 = onSnapshot(query(collection(db, 'couriers'), orderBy('name')), (snap) =>
      setCouriers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CourierBalance, 'id'>) }))),
    );
    const u3 = onSnapshot(
      query(collection(db, 'ledger'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) =>
        setLedger(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerDoc, 'id'>) }))),
    );
    const u4 = onSnapshot(doc(db, 'settings', 'app'), (snap) => {
      if (snap.exists()) setSettings({ ...DEFAULT_SETTINGS, ...(snap.data() as Partial<AppSettings>) });
    });
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, []);

  const courierNameMap = new Map(couriers.map((c) => [c.id, c.name]));
  const pendingWithdrawals = withdrawals.filter((w) => w.status === 'REQUESTED');
  const minusCouriers = couriers.filter((c) => c.balance < 0);

  async function onApprove(w: WithdrawalDoc) {
    const proof = window.prompt('URL bukti transfer (opsional, boleh dikosongkan):', '') ?? '';
    try {
      await approveWithdrawal(w.id, user?.uid ?? 'admin', proof, 'Disetujui & ditransfer');
      setMsg(`Tarik saldo ${w.courierName} (${rupiah(w.amount)}) berhasil disetujui.`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Gagal menyetujui tarik saldo');
    }
  }

  async function onReject(w: WithdrawalDoc) {
    const reason = window.prompt('Alasan penolakan:', 'Saldo atau data rekening tidak sesuai');
    if (reason === null) return;
    try {
      await rejectWithdrawal(w.id, user?.uid ?? 'admin', reason);
      setMsg(`Permintaan tarik saldo ${w.courierName} ditolak.`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Gagal menolak');
    }
  }

  async function onDeposit(e: FormEvent) {
    e.preventDefault();
    const amt = Number(depositAmount);
    if (!depositCourierId || amt <= 0) return;
    const target = couriers.find((c) => c.id === depositCourierId);
    const projectedBalance = (target?.balance ?? 0) + amt;
    try {
      await recordCourierDeposit(
        depositCourierId,
        amt,
        depositNote,
        settings.courierMinBalance,
      );
      if (projectedBalance < settings.courierMinBalance) {
        const shortfall = settings.courierMinBalance - projectedBalance;
        setMsg(
          `Setoran ${rupiah(amt)} dicatat (saldo ${target?.name ?? 'kurir'} sekarang ${rupiah(projectedBalance)}). Kurang top-up minimal ${rupiah(shortfall)} lagi agar bisa ONLINE kembali (batas ${rupiah(settings.courierMinBalance)}).`,
        );
      } else {
        setMsg(
          `Setoran ${rupiah(amt)} berhasil dicatat (saldo ${target?.name ?? 'kurir'} sekarang ${rupiah(projectedBalance)}). Akun sudah bisa ONLINE kembali.`,
        );
      }
      setDepositAmount('');
      setDepositNote('');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Gagal mencatat setoran');
    }
  }

  return (
    <AdminShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#111111]">Keuangan Kurir</h1>
          <p className="text-sm text-zinc-500">
            Kelola permintaan tarik saldo sesuai permintaan kurir, setoran saldo minus, dan buku besar
            ledger.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            downloadCsv(
              `gastech-ledger-${new Date().toISOString().slice(0, 10)}.csv`,
              ['Kurir', 'Jenis', 'Nominal', 'Saldo Akhir', 'Catatan'],
              ledger.map((l) => [
                courierNameMap.get(l.courierId) ?? l.courierId,
                LEDGER_TYPE_LABEL[l.type] ?? l.type,
                l.amount,
                l.balanceAfter ?? '',
                l.note ?? '',
              ]),
            )
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:bg-zinc-50"
        >
          <Download className="h-3.5 w-3.5" /> Export Ledger (CSV)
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

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-zinc-200 bg-white p-5">
          <div className="text-xs text-zinc-500">Permintaan Tarik Saldo</div>
          <div className="mt-1 text-2xl font-bold text-[#d32f2f]">
            {pendingWithdrawals.length} menunggu
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-5">
          <div className="text-xs text-zinc-500">Kurir Saldo Minus</div>
          <div className="mt-1 text-2xl font-bold text-[#111111]">{minusCouriers.length} kurir</div>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-5">
          <div className="text-xs text-zinc-500">Batas Minus / Min Tarik</div>
          <div className="mt-1 text-lg font-bold text-[#111111]">
            {rupiah(settings.courierMinBalance)} / {rupiah(settings.withdrawalMin)}
          </div>
        </div>
      </div>

      <div className="mb-4 flex gap-2">
        {(
          [
            ['WITHDRAWALS', `Tarik Saldo (${pendingWithdrawals.length})`],
            ['BALANCES', 'Saldo & Setoran Minus'],
            ['LEDGER', 'Riwayat Ledger'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`rounded-lg px-4 py-2 text-xs font-semibold ${
              tab === k
                ? 'bg-[#111111] text-white'
                : 'border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'WITHDRAWALS' && (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase text-zinc-500">
              <tr>
                <th className="px-4 py-3">Kurir</th>
                <th className="px-4 py-3">Nominal</th>
                <th className="px-4 py-3">Rekening / E-Wallet</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {withdrawals.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-zinc-400">
                    Belum ada permintaan tarik saldo.
                  </td>
                </tr>
              )}
              {withdrawals.map((w) => (
                <tr key={w.id}>
                  <td className="px-4 py-3 font-medium text-[#111111]">{w.courierName}</td>
                  <td className="px-4 py-3 font-bold text-[#d32f2f]">{rupiah(w.amount)}</td>
                  <td className="px-4 py-3 text-xs text-zinc-700">
                    <div>{w.destination}</div>
                    {w.note && <div className="text-zinc-400">{w.note}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        w.status === 'PAID'
                          ? 'bg-green-100 text-green-800'
                          : w.status === 'REJECTED'
                            ? 'bg-red-100 text-[#d32f2f]'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {w.status === 'PAID'
                        ? 'Selesai'
                        : w.status === 'REJECTED'
                          ? 'Ditolak'
                          : 'Menunggu'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {w.status === 'REQUESTED' && (
                      <div className="flex gap-1.5">
                        <button
                          onClick={() => void onApprove(w)}
                          className="inline-flex items-center gap-1 rounded bg-green-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-green-700"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Setujui
                        </button>
                        <button
                          onClick={() => void onReject(w)}
                          className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2.5 py-1 text-xs text-zinc-700 hover:bg-red-50 hover:text-[#d32f2f]"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Tolak
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'BALANCES' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <form
            onSubmit={onDeposit}
            className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-1"
          >
            <h2 className="flex items-center gap-2 font-bold text-[#111111]">
              <ArrowDownCircle className="h-4 w-4 text-[#d32f2f]" /> Catat Setoran Kurir
            </h2>
            <p className="text-xs text-zinc-500">
              Gunakan saat kurir menyetor uang komisi (melunasi saldo minus dari order Cash).
            </p>
            <select
              required
              value={depositCourierId}
              onChange={(e) => setDepositCourierId(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            >
              <option value="">-- Pilih Kurir --</option>
              {couriers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (Saldo: {rupiah(c.balance ?? 0)})
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1000}
              required
              placeholder="Nominal setoran (Rp)"
              value={depositAmount}
              onChange={(e) => setDepositAmount(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
            {(() => {
              const selected = couriers.find((c) => c.id === depositCourierId);
              if (!selected) return null;
              const curBal = selected.balance ?? 0;
              const amt = Number(depositAmount) || 0;
              const afterBal = curBal + amt;
              if (afterBal < settings.courierMinBalance) {
                const shortfall = settings.courierMinBalance - afterBal;
                return (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    {amt > 0 ? (
                      <>
                        Setelah top-up {rupiah(amt)}, saldo menjadi{' '}
                        <strong>{rupiah(afterBal)}</strong> — masih kurang minimal{' '}
                        <strong>{rupiah(shortfall)}</strong> lagi agar kurir bisa ONLINE.
                      </>
                    ) : (
                      <>
                        Saldo melewati batas ({rupiah(settings.courierMinBalance)}). Minimal
                        top-up <strong>{rupiah(shortfall)}</strong> agar bisa ONLINE, atau{' '}
                        <strong>{rupiah(-curBal)}</strong> untuk lunas.
                      </>
                    )}
                  </div>
                );
              }
              return null;
            })()}
            <input
              placeholder="Catatan (contoh: Setor tunai ke admin)"
              value={depositNote}
              onChange={(e) => setDepositNote(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-[#d32f2f] py-2 text-sm font-semibold text-white hover:bg-[#b71c1c]"
            >
              Simpan Setoran
            </button>
          </form>

          <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white lg:col-span-2">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Kurir</th>
                  <th className="px-4 py-3">Saldo Saat Ini</th>
                  <th className="px-4 py-3">Status Batas Minus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {couriers.map((c) => {
                  const overLimit = (c.balance ?? 0) < settings.courierMinBalance;
                  return (
                    <tr key={c.id} className={overLimit ? 'bg-red-50/50' : ''}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#111111]">{c.name}</div>
                        <div className="text-xs text-zinc-500">{c.phone}</div>
                      </td>
                      <td
                        className={`px-4 py-3 font-bold ${(c.balance ?? 0) < 0 ? 'text-[#d32f2f]' : 'text-green-700'}`}
                      >
                        {rupiah(c.balance ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {overLimit ? (
                          <span className="rounded-full bg-[#d32f2f] px-2.5 py-0.5 font-semibold text-white">
                            Melewati batas • kurang min.{' '}
                            {rupiah(settings.courierMinBalance - (c.balance ?? 0))}
                          </span>
                        ) : (
                          <span className="text-zinc-500">Aman</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'LEDGER' && (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase text-zinc-500">
              <tr>
                <th className="px-4 py-3">Kurir</th>
                <th className="px-4 py-3">Jenis</th>
                <th className="px-4 py-3">Nominal</th>
                <th className="px-4 py-3">Saldo Akhir</th>
                <th className="px-4 py-3">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {ledger.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-zinc-400">
                    Belum ada catatan ledger.
                  </td>
                </tr>
              )}
              {ledger.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-3 font-medium text-[#111111]">
                    {courierNameMap.get(l.courierId) ?? l.courierId}
                  </td>
                  <td className="px-4 py-3 text-xs text-zinc-600">
                    {LEDGER_TYPE_LABEL[l.type] ?? l.type}
                  </td>
                  <td
                    className={`px-4 py-3 font-bold ${l.amount >= 0 ? 'text-green-700' : 'text-[#d32f2f]'}`}
                  >
                    {l.amount >= 0 ? '+' : ''}
                    {rupiah(l.amount)}
                  </td>
                  <td className="px-4 py-3 text-xs font-medium text-zinc-700">
                    {l.balanceAfter !== undefined ? rupiah(l.balanceAfter) : '-'}
                  </td>
                  <td className="px-4 py-3 text-xs text-zinc-500">{l.note ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminShell>
  );
}
