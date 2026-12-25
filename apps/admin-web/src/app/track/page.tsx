'use client';

import { FormEvent, Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { doc, onSnapshot } from 'firebase/firestore';
import { CheckCircle2, Clock, Bike } from 'lucide-react';
import { getFirebaseDb, isFirebaseConfigured } from '@/lib/firebase';
import { SERVICE_LABEL, STATUS_LABEL, type OrderStatus, type ServiceType } from '@/lib/orders';

interface PublicTrackingDoc {
  code: string;
  status: OrderStatus;
  serviceType: ServiceType;
  areaName: string;
  courierName?: string | null;
}

const STEPS: OrderStatus[] = ['SEARCHING', 'ACCEPTED', 'AT_PICKUP', 'ON_TRIP', 'ARRIVED', 'COMPLETED'];

function TrackContent() {
  const params = useSearchParams();
  const initialCode = (params.get('code') ?? '').trim().toUpperCase();
  const [inputCode, setInputCode] = useState(initialCode);
  const [activeCode, setActiveCode] = useState(initialCode);
  const [data, setData] = useState<PublicTrackingDoc | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!activeCode || !isFirebaseConfigured) return;
    setNotFound(false);
    const unsub = onSnapshot(
      doc(getFirebaseDb(), 'publicTracking', activeCode),
      (snap) => {
        if (snap.exists()) {
          setData(snap.data() as PublicTrackingDoc);
          setNotFound(false);
        } else {
          setData(null);
          setNotFound(true);
        }
      },
      () => setNotFound(true),
    );
    return unsub;
  }, [activeCode]);

  function onSearch(e: FormEvent) {
    e.preventDefault();
    const clean = inputCode.trim().toUpperCase();
    if (clean) setActiveCode(clean);
  }

  const currentIdx = data ? STEPS.indexOf(data.status) : -1;

  return (
    <div className="min-h-screen bg-[#111111] px-4 py-10 text-white">
      <div className="mx-auto max-w-md">
        <div className="mb-6 text-center">
          <img
            src="/logo.jpg"
            alt="GasTech"
            className="mx-auto mb-3 h-14 w-14 rounded-xl object-cover shadow"
          />
          <h1 className="text-2xl font-bold">
            Gas<span className="text-[#d32f2f]">Tech</span> Tracking
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Lacak status pesanan kurir Anda secara realtime • gastech.my.id
          </p>
        </div>

        <form onSubmit={onSearch} className="mb-6 flex gap-2">
          <input
            value={inputCode}
            onChange={(e) => setInputCode(e.target.value)}
            placeholder="Masukkan kode order (contoh: GT-261225-1234)"
            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-sm text-white outline-none focus:border-[#d32f2f]"
          />
          <button
            type="submit"
            className="rounded-lg bg-[#d32f2f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#b71c1c]"
          >
            Lacak
          </button>
        </form>

        {notFound && (
          <div className="rounded-xl bg-zinc-900 p-6 text-center text-sm text-zinc-400">
            Kode order <strong className="text-white">{activeCode}</strong> belum ditemukan.
          </div>
        )}

        {data && (
          <div className="rounded-2xl bg-white p-6 text-[#111111] shadow-xl">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-4">
              <div>
                <div className="text-xs text-zinc-500">Kode Pesanan</div>
                <div className="text-lg font-bold">{data.code}</div>
              </div>
              <span className="rounded-full bg-[#d32f2f] px-3 py-1 text-xs font-bold text-white">
                {STATUS_LABEL[data.status] ?? data.status}
              </span>
            </div>

            <div className="my-4 space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-zinc-500">Layanan</span>
                <span className="font-semibold">
                  {SERVICE_LABEL[data.serviceType] ?? data.serviceType}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Wilayah</span>
                <span className="font-semibold">{data.areaName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Kurir</span>
                <span className="inline-flex items-center gap-1 font-semibold">
                  <Bike className="h-4 w-4 text-[#d32f2f]" />
                  {data.courierName || 'Sedang mencarikan kurir...'}
                </span>
              </div>
            </div>

            {data.status === 'CANCELLED' ? (
              <div className="rounded-lg bg-red-50 p-3 text-center text-xs font-semibold text-[#d32f2f]">
                Pesanan ini telah dibatalkan.
              </div>
            ) : (
              <ol className="mt-5 space-y-3 border-t border-zinc-100 pt-4">
                {STEPS.map((st, idx) => {
                  const done = currentIdx >= idx;
                  return (
                    <li key={st} className="flex items-center gap-3 text-sm">
                      {done ? (
                        <CheckCircle2 className="h-5 w-5 shrink-0 text-green-600" />
                      ) : (
                        <Clock className="h-5 w-5 shrink-0 text-zinc-300" />
                      )}
                      <span className={done ? 'font-semibold text-[#111111]' : 'text-zinc-400'}>
                        {STATUS_LABEL[st]}
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function TrackPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#111111]" />}>
      <TrackContent />
    </Suspense>
  );
}
