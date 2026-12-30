'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import { MessageSquare, Search, Send, Trash2 } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { useAuth } from '@/lib/auth';
import { getFirebaseAuth, getFirebaseDb } from '@/lib/firebase';
import { isCourierTrulyOnline } from '@/lib/places';

interface CourierLite {
  id: string;
  name: string;
  phone: string;
  vehicleType: 'MOTOR' | 'CAR';
  plate?: string;
  photoUrl?: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  isOnline: boolean;
  lastSeenAt?: { seconds: number } | null;
}

interface ChatRoomDoc {
  id: string;
  courierId: string;
  courierName: string;
  courierPhotoUrl?: string | null;
  lastMessage: string;
  lastSenderRole: 'ADMIN' | 'COURIER';
  unreadByAdmin: number;
  unreadByCourier: number;
  updatedAt?: Timestamp;
}

interface ChatMessageDoc {
  id: string;
  senderId: string;
  senderRole: 'ADMIN' | 'COURIER';
  senderName: string;
  text: string;
  createdAt?: Timestamp;
}

function formatClock(ts?: Timestamp): string {
  if (!ts) return '';
  return ts.toDate().toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatShortDate(ts?: Timestamp): string {
  if (!ts) return '';
  const d = ts.toDate();
  const now = new Date();
  if (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  ) {
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
}

export default function CourierChatPage() {
  const { user } = useAuth();
  const [couriers, setCouriers] = useState<CourierLite[]>([]);
  const [rooms, setRooms] = useState<Record<string, ChatRoomDoc>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageDoc[]>([]);
  const [search, setSearch] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const db = getFirebaseDb();
    const u1 = onSnapshot(collection(db, 'couriers'), (snap) =>
      setCouriers(
        snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CourierLite, 'id'>) })),
      ),
    );
    const u2 = onSnapshot(collection(db, 'courierChats'), (snap) => {
      const next: Record<string, ChatRoomDoc> = {};
      snap.docs.forEach((d) => {
        next[d.id] = { id: d.id, ...(d.data() as Omit<ChatRoomDoc, 'id'>) };
      });
      setRooms(next);
    });
    return () => {
      u1();
      u2();
    };
  }, []);

  // Urutkan kurir berdasarkan chat terbaru / unread dulu, lalu nama
  const sortedCouriers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return couriers
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.plate ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const ra = rooms[a.id];
        const rb = rooms[b.id];
        const ta = ra?.updatedAt?.seconds ?? 0;
        const tb = rb?.updatedAt?.seconds ?? 0;
        if (tb !== ta) return tb - ta;
        if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [couriers, rooms, search]);

  const selectedCourier = useMemo(
    () => couriers.find((c) => c.id === selectedId) ?? null,
    [couriers, selectedId],
  );

  // Dengarkan pesan realtime untuk kurir terpilih & reset unreadByAdmin
  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }
    const db = getFirebaseDb();
    const qMsg = query(
      collection(db, 'courierChats', selectedId, 'messages'),
      orderBy('createdAt', 'asc'),
    );
    const unsub = onSnapshot(qMsg, (snap) => {
      setMessages(
        snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessageDoc, 'id'>) })),
      );
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    });
    return unsub;
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    const room = rooms[selectedId];
    if (room && room.unreadByAdmin > 0) {
      void updateDoc(doc(getFirebaseDb(), 'courierChats', selectedId), {
        unreadByAdmin: 0,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }, [selectedId, rooms]);

  async function onSend(e: FormEvent) {
    e.preventDefault();
    if (!user || !selectedCourier) return;
    const body = text.trim();
    if (!body) return;

    setSending(true);
    setError('');
    try {
      const db = getFirebaseDb();
      const cid = selectedCourier.id;
      const roomRef = doc(db, 'courierChats', cid);
      const existing = rooms[cid];

      await addDoc(collection(db, 'courierChats', cid, 'messages'), {
        senderId: user.uid,
        senderRole: 'ADMIN',
        senderName: user.name || 'Admin GasTech',
        text: body,
        createdAt: serverTimestamp(),
      });

      const validPhoto =
        typeof selectedCourier.photoUrl === 'string' &&
        (selectedCourier.photoUrl.startsWith('http') ||
          selectedCourier.photoUrl.startsWith('data:image/'))
          ? selectedCourier.photoUrl
          : null;

      await setDoc(
        roomRef,
        {
          courierId: cid,
          courierName: selectedCourier.name,
          courierPhotoUrl: validPhoto,
          lastMessage: body,
          lastSenderRole: 'ADMIN',
          unreadByAdmin: 0,
          unreadByCourier: existing ? increment(1) : 1,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      setText('');

      // Kirim FCM Push Notification mengambang ke HP kurir (non-blocking)
      void getFirebaseAuth()
        .currentUser?.getIdToken()
        .then((idToken) => {
          if (!idToken) return;
          return fetch('https://gastech-wa-webhook.vercel.app/api/wa-send', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              action: 'push-courier-chat',
              courierId: cid,
              title: '💬 Pesan Baru dari Admin GasTech',
              message: body,
            }),
          });
        })
        .catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim pesan');
    } finally {
      setSending(false);
    }
  }

  return (
    <AdminShell>
      <div className="mb-4">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-[#111111]">
          <MessageSquare className="h-6 w-6 text-[#d32f2f]" />
          Chat Kurir (APK Realtime)
        </h1>
        <p className="text-sm text-zinc-500">
          Kirim pesan langsung ke APK kurir dan terima balasan secara realtime.
        </p>
      </div>

      {error && (
        <div className="mb-3 rounded-lg bg-red-50 px-4 py-2 text-xs text-[#d32f2f]">{error}</div>
      )}

      <div className="grid h-[calc(100vh-195px)] min-h-[500px] overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs md:grid-cols-12">
        {/* Daftar Kurir */}
        <div className="flex min-h-0 flex-col overflow-hidden border-b border-zinc-200 md:col-span-4 md:border-b-0 md:border-r">
          <div className="border-b border-zinc-100 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama / HP kurir..."
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 py-2 pl-9 pr-3 text-xs outline-none focus:border-[#d32f2f] focus:bg-white"
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-zinc-100">
            {sortedCouriers.length === 0 && (
              <div className="p-6 text-center text-xs text-zinc-400">
                Tidak ada kurir ditemukan.
              </div>
            )}
            {sortedCouriers.map((c) => {
              const room = rooms[c.id];
              const unread = room?.unreadByAdmin ?? 0;
              const isSelected = selectedId === c.id;
              const hasPhoto =
                typeof c.photoUrl === 'string' &&
                (c.photoUrl.startsWith('http') || c.photoUrl.startsWith('data:image/'));

              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className={`flex w-full cursor-pointer items-center gap-3 px-3.5 py-3 text-left transition ${
                    isSelected ? 'bg-red-50/70' : 'hover:bg-zinc-50'
                  }`}
                >
                  <div className="relative shrink-0">
                    {hasPhoto ? (
                      <img
                        src={c.photoUrl!}
                        alt={c.name}
                        className="h-10 w-10 rounded-full border border-zinc-200 object-cover"
                      />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-100 text-sm font-bold text-[#d32f2f]">
                        {(c.name || 'K').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <span
                      className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white ${
                        isCourierTrulyOnline(c) ? 'bg-green-500' : 'bg-zinc-400'
                      }`}
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-[#111111]">
                        {c.name}
                      </span>
                      <span className="shrink-0 text-[10px] text-zinc-400">
                        {formatShortDate(room?.updatedAt)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-zinc-500">
                        {room?.lastMessage
                          ? `${room.lastSenderRole === 'ADMIN' ? 'Anda: ' : ''}${room.lastMessage}`
                          : c.phone}
                      </span>
                      {unread > 0 && (
                        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#d32f2f] px-1.5 text-[10px] font-bold text-white">
                          {unread}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Ruang Chat */}
        <div className="flex min-h-0 flex-col overflow-hidden bg-zinc-50 md:col-span-8">
          {!selectedCourier ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-zinc-400">
              <MessageSquare className="mb-3 h-12 w-12 opacity-30" />
              <div className="text-sm font-semibold text-zinc-600">Pilih kurir untuk mulai chat</div>
              <p className="mt-1 text-xs">
                Pesan yang dikirim langsung muncul di APK kurir lengkap dengan notifikasi.
              </p>
            </div>
          ) : (
            <>
              {/* Header Chat */}
              <div className="flex items-center justify-between border-b border-zinc-200 bg-white px-4 py-3">
                <div className="flex items-center gap-3">
                  {selectedCourier.photoUrl &&
                  (selectedCourier.photoUrl.startsWith('http') ||
                    selectedCourier.photoUrl.startsWith('data:image/')) ? (
                    <img
                      src={selectedCourier.photoUrl}
                      alt={selectedCourier.name}
                      className="h-9 w-9 rounded-full border border-zinc-200 object-cover"
                    />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-red-100 text-xs font-bold text-[#d32f2f]">
                      {(selectedCourier.name || 'K').slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <div className="text-sm font-bold text-[#111111]">{selectedCourier.name}</div>
                    <div className="text-[11px] text-zinc-500">
                      {selectedCourier.phone} •{' '}
                      <span
                        className={
                          isCourierTrulyOnline(selectedCourier)
                            ? 'font-semibold text-green-600'
                            : 'text-zinc-400'
                        }
                      >
                        {isCourierTrulyOnline(selectedCourier) ? 'Online' : 'Offline'}
                      </span>
                    </div>
                  </div>
                </div>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (
                        !window.confirm(
                          `Hapus semua riwayat chat dengan ${selectedCourier.name}?`,
                        )
                      ) {
                        return;
                      }
                      try {
                        const db = getFirebaseDb();
                        const cid = selectedCourier.id;
                        const snap = await getDocs(
                          collection(db, 'courierChats', cid, 'messages'),
                        );
                        await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
                        await deleteDoc(doc(db, 'courierChats', cid)).catch(() => {});
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Gagal menghapus chat');
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-[#d32f2f] hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Hapus Chat
                  </button>
                )}
              </div>

              {/* Daftar Pesan */}
              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-4">
                {messages.length === 0 && (
                  <div className="py-12 text-center text-xs text-zinc-400">
                    Belum ada percakapan dengan {selectedCourier.name}. Kirim pesan pertama di
                    bawah!
                  </div>
                )}
                {messages.map((m) => {
                  const isAdmin = m.senderRole === 'ADMIN';
                  return (
                    <div
                      key={m.id}
                      className={`flex ${isAdmin ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs ${
                          isAdmin
                            ? 'rounded-br-sm bg-[#d32f2f] text-white'
                            : 'rounded-bl-sm border border-zinc-200 bg-white text-[#111111]'
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words leading-relaxed">{m.text}</p>
                        <div
                          className={`mt-1 text-right text-[10px] ${
                            isAdmin ? 'text-white/75' : 'text-zinc-400'
                          }`}
                        >
                          {formatClock(m.createdAt)}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              {/* Input Pesan */}
              <form
                onSubmit={(e) => void onSend(e)}
                className="flex items-center gap-2 border-t border-zinc-200 bg-white p-3"
              >
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={1000}
                  placeholder={`Tulis pesan untuk ${selectedCourier.name}...`}
                  className="flex-1 rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#d32f2f]"
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#d32f2f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#b71c1c] disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  Kirim
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
