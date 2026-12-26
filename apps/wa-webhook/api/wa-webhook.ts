import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

function getDb() {
  if (getApps().length === 0) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON belum diset di environment variables');
    initializeApp({ credential: cert(JSON.parse(raw)) });
  }
  return getFirestore();
}

function normalizeWa(raw: string): string {
  let p = raw.replace(/[^0-9]/g, '');
  if (p.startsWith('0')) p = '62' + p.slice(1);
  else if (p.startsWith('8')) p = '62' + p;
  return p;
}

function generateOrderCode(): string {
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `GT-${rand}`;
}

const STATUS_ID: Record<string, string> = {
  PENDING_ADMIN: 'Menunggu Konfirmasi Admin (Carteran)',
  WAITING_PAYMENT: 'Menunggu Pembayaran Awal',
  SEARCHING: 'Sedang Mencari Kurir',
  ACCEPTED: 'Kurir Menuju Titik Jemput',
  AT_PICKUP: 'Kurir Tiba di Titik Jemput',
  ON_TRIP: 'Kurir Dalam Perjalanan ke Tujuan',
  ARRIVED: 'Kurir Sudah Sampai di Tujuan',
  COMPLETED: 'Pesanan Selesai',
  CANCELLED: 'Pesanan Dibatalkan',
};

interface ServiceChoice {
  key: string;
  label: string;
  serviceType: 'RIDE' | 'SEND' | 'SHOP' | 'CHARTER';
  vehicleType: 'MOTOR' | 'CAR';
}

const SERVICE_CHOICES: ServiceChoice[] = [
  { key: '1', label: 'Ojek Motor', serviceType: 'RIDE', vehicleType: 'MOTOR' },
  { key: '2', label: 'Antar Jemput (Mobil)', serviceType: 'RIDE', vehicleType: 'CAR' },
  { key: '3', label: 'Kirim Barang', serviceType: 'SEND', vehicleType: 'MOTOR' },
  { key: '4', label: 'Jastip / Titip Beli', serviceType: 'SHOP', vehicleType: 'MOTOR' },
  { key: '5', label: 'Carteran / Antar Jemput Sekolah', serviceType: 'CHARTER', vehicleType: 'MOTOR' },
];

const DEFAULT_SESSION_TIMEOUT_MIN = 5;

function buildWelcomeMenuText(timeoutMin: number): string {
  return (
    `Halo Kak! Selamat datang di *GasTech Nunukan* 🛵🚗\n` +
    `Layanan kurir & ojek online cepat dan terpercaya di Nunukan.\n\n` +
    `Silakan pilih jenis layanan yang Kakak butuhkan dengan membalas *angka (1–5)*:\n\n` +
    `1️⃣ *Ojek Motor* — Antar jemput penumpang cepat\n` +
    `2️⃣ *Antar Jemput (Mobil)* — Antar penumpang lebih nyaman\n` +
    `3️⃣ *Kirim Barang* — Kirim paket, makanan & dokumen\n` +
    `4️⃣ *Jastip / Titip Beli* — Titip belanja makanan/kebutuhan\n` +
    `5️⃣ *Carteran / Antar Jemput Sekolah* — Langganan & carteran\n\n` +
    `💡 Cukup balas dengan angka *1–5* sesuai layanan yang Kakak mau ya!\n\n` +
    `⏳ _Sesi chat akan otomatis berakhir dalam ${timeoutMin} menit jika belum ada pilihan._`
  );
}

function buildSessionClosedText(timeoutMin: number): string {
  return (
    `Sesi chat otomatis ditutup karena belum ada pilihan layanan dalam ${timeoutMin} menit 🙏\n\n` +
    `Jika Kakak ingin memesan layanan *GasTech Nunukan* nanti, silakan kirim pesan lagi kapan saja ya Kak!`
  );
}

function detectServiceChoice(text: string): ServiceChoice | null {
  const clean = text.trim();
  const numMatch = clean.match(/^([1-5])(?:\s|[\.\-\)\:,]|$)/);
  if (numMatch) {
    return SERVICE_CHOICES[Number(numMatch[1]) - 1] ?? null;
  }
  const lower = clean.toLowerCase();
  if (/\b(antar\s*mobil|mobil|car)\b/.test(lower)) return SERVICE_CHOICES[1];
  if (/\b(kirim\s*barang|kirim\s*paket|paket|dokumen)\b/.test(lower)) return SERVICE_CHOICES[2];
  if (/\b(jastip|titip\s*beli|belanja)\b/.test(lower)) return SERVICE_CHOICES[3];
  if (/\b(carter|carteran|sekolah|antar\s*jemput\s*sekolah)\b/.test(lower)) return SERVICE_CHOICES[4];
  if (/\b(ojek|ojek\s*motor|antar\s*penumpang)\b/.test(lower)) return SERVICE_CHOICES[0];
  return null;
}

async function sendViaFonnte(
  target: string,
  message: string,
  scheduleUnixSec?: number,
): Promise<string | null> {
  const token = (process.env.FONNTE_TOKEN ?? '').trim();
  if (!token) return null;
  const form = new URLSearchParams();
  form.set('target', target);
  form.set('message', message);
  form.set('countryCode', '62');
  if (scheduleUnixSec && scheduleUnixSec > 0) {
    form.set('schedule', String(Math.floor(scheduleUnixSec)));
  }
  const resp = await fetch('https://api.fonnte.com/send', {
    method: 'POST',
    headers: {
      Authorization: token,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  }).catch((err) => {
    console.error('Fonnte send network error:', err);
    return null;
  });
  if (!resp) return null;
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok || data.status === false) {
    console.error('Fonnte send failed:', resp.status, data);
    return null;
  }
  if (Array.isArray(data.id) && data.id.length > 0) {
    return String(data.id[0]);
  }
  if (typeof data.id === 'string' || typeof data.id === 'number') {
    return String(data.id);
  }
  return null;
}

async function cancelFonnteMessage(messageId: string): Promise<void> {
  const token = (process.env.FONNTE_TOKEN ?? '').trim();
  if (!token || !messageId) return;
  const form = new URLSearchParams();
  form.set('id', messageId);
  await fetch('https://api.fonnte.com/delete-message', {
    method: 'POST',
    headers: {
      Authorization: token,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  }).catch((err) => {
    console.error('Fonnte cancel scheduled error:', err);
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'GET') {
    return res.status(200).json({
      status: 'ok',
      service: 'GasTech WA Gateway (Fonnte + AutoResponder)',
      fonnteConfigured: Boolean((process.env.FONNTE_TOKEN ?? '').trim()),
    });
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Validasi secret opsional (?secret=... atau header x-webhook-secret)
  const expectedSecret = process.env.WEBHOOK_SECRET;
  const givenSecret =
    (typeof req.query.secret === 'string' ? req.query.secret : '') ||
    (req.headers['x-webhook-secret'] as string | undefined) ||
    '';
  if (expectedSecret && givenSecret !== expectedSecret) {
    return res.status(401).json({ replies: [] });
  }

  let isFonntePayload = false;
  let customerWa = '';

  try {
    const rawBody =
      typeof req.body === 'string'
        ? (JSON.parse(req.body) as Record<string, unknown>)
        : ((req.body ?? {}) as Record<string, unknown>);
    const body = rawBody ?? {};
    const q = (body.query ?? {}) as Record<string, unknown>;

    // Deteksi format Fonnte vs AutoResponder WA
    isFonntePayload = !body.query && typeof body.sender === 'string';
    const senderRaw = String(isFonntePayload ? body.sender ?? '' : q.sender ?? '').trim();
    const isGroup = isFonntePayload
      ? senderRaw.includes('@g.us') || senderRaw.includes('-') || body.isgroup === true
      : Boolean(q.isGroup);
    const senderName = String(
      isFonntePayload ? body.name ?? body.pushname ?? '' : q.sender ?? '',
    ).trim();
    const message = String(
      isFonntePayload ? body.message ?? body.text ?? '' : q.message ?? '',
    ).trim();

    console.log('WA Webhook incoming:', {
      source: isFonntePayload ? 'fonnte' : 'autoresponder',
      isGroup,
      senderRaw,
      msgLen: message.length,
    });

    // Abaikan pesan grup atau pesan kosong
    if (isGroup || !senderRaw || !message) {
      return res.status(200).json({ replies: [] });
    }

    customerWa = normalizeWa(senderRaw);
    if (customerWa.length < 9) {
      return res.status(200).json({ replies: [] });
    }

    const db = getDb();

    // Perintah cepat: CEK GT-xxxx untuk melacak status pesanan via WA
    const cekMatch = message.match(/\b(?:cek|lacak|status)\s+(GT-\d{3,6})\b/i);
    if (cekMatch) {
      const targetCode = cekMatch[1].toUpperCase();
      const trackSnap = await db.collection('publicTracking').doc(targetCode).get();
      let replyText: string;
      if (!trackSnap.exists) {
        replyText = `Kode pesanan *${targetCode}* belum ditemukan di sistem GasTech. Pastikan kode order benar ya Kak 🙏`;
      } else {
        const t = trackSnap.data() ?? {};
        const st = STATUS_ID[String(t.status ?? '')] ?? String(t.status ?? '-');
        const kurir = t.courierName
          ? `${t.courierName}${t.courierPlate ? ` (${t.courierPlate})` : ''}`
          : 'Sedang mencarikan kurir';
        replyText =
          `📍 *Status Pesanan ${targetCode}*\n` +
          `• Status: *${st}*\n` +
          `• Kurir: ${kurir}\n` +
          `• Lacak peta realtime: https://gastech.my.id/track?code=${targetCode}`;
      }
      if (isFonntePayload) await sendViaFonnte(customerWa, replyText);
      return res.status(200).json({ replies: [{ message: replyText }] });
    }

    // Cek apakah pelanggan sudah punya order aktif (mencegah spam / duplikat order)
    // Filter status di memori agar tidak membutuhkan composite index Firestore
    const ACTIVE_STATUSES = new Set([
      'PENDING_ADMIN',
      'WAITING_PAYMENT',
      'SEARCHING',
      'ACCEPTED',
      'AT_PICKUP',
      'ON_TRIP',
      'ARRIVED',
    ]);
    const customerOrdersSnap = await db
      .collection('orders')
      .where('customerWa', '==', customerWa)
      .limit(20)
      .get();
    const activeDoc = customerOrdersSnap.docs.find((d) =>
      ACTIVE_STATUSES.has(String(d.data()?.status ?? '')),
    );

    if (activeDoc) {
      // Hemat kuota Fonnte: diamkan chat basa-basi (ok, makasih, dll.) saat order masih aktif.
      // Customer tetap bisa cek status kapan saja dengan mengetik "CEK GT-xxxx".
      return res.status(200).json({ replies: [] });
    }

    // Ambil pengaturan (termasuk durasi timeout sesi chat)
    const settingsSnap = await db.collection('settings').doc('app').get();
    const rawTimeoutMin = Number(settingsSnap.data()?.waSessionTimeoutMinutes ?? DEFAULT_SESSION_TIMEOUT_MIN);
    const sessionTimeoutMin =
      Number.isFinite(rawTimeoutMin) && rawTimeoutMin >= 1 && rawTimeoutMin <= 60
        ? Math.round(rawTimeoutMin)
        : DEFAULT_SESSION_TIMEOUT_MIN;

    // Baca sesi chat terakhir pelanggan (tutup sesi secara diam-diam tanpa habiskan kuota)
    const sessionRef = db.collection('waSessions').doc(customerWa);
    const sessionSnap = await sessionRef.get();
    const sessionData = sessionSnap.exists ? (sessionSnap.data() ?? {}) : null;
    const prevScheduledId = String(sessionData?.scheduledCloseId ?? '').trim();
    const prevExpiresAtMs = Number(sessionData?.expiresAtMs ?? 0);
    const hasActiveMenuSession =
      sessionData?.state === 'AWAITING_SERVICE' && prevExpiresAtMs > 0 && Date.now() <= prevExpiresAtMs;
    const isSessionExpired =
      sessionData?.state === 'AWAITING_SERVICE' && prevExpiresAtMs > 0 && Date.now() > prevExpiresAtMs;

    // Deteksi apakah pelanggan sudah memilih salah satu dari 5 jenis layanan
    const selectedService = detectServiceChoice(message);
    const isNumericOnlyChoice = /^[1-5](?:[\.\-\)\:,])?$/.test(message.trim());

    // Anti-spam menu (hemat kuota): jika menu baru dikirim (< 5 menit) dan customer kirim pesan selain 1-5 lagi, jangan kirim menu berulang
    if (!selectedService && hasActiveMenuSession) {
      return res.status(200).json({ replies: [] });
    }

    // Jika belum memilih layanan, ATAU membalas angka pendek setelah sesi sebelumnya kedaluwarsa -> kirim menu baru (tutup sesi diam-diam di DB)
    if (!selectedService || (isNumericOnlyChoice && isSessionExpired)) {
      if (isFonntePayload && prevScheduledId && !isSessionExpired) {
        await cancelFonnteMessage(prevScheduledId);
      }

      const menuText =
        isSessionExpired && isNumericOnlyChoice
          ? `⏳ Sesi sebelumnya sudah berakhir ya Kak. Silakan pilih ulang layanan di bawah ini:\n\n` +
            buildWelcomeMenuText(sessionTimeoutMin)
          : buildWelcomeMenuText(sessionTimeoutMin);

      if (isFonntePayload) {
        await sendViaFonnte(customerWa, menuText);
      }

      await sessionRef
        .set(
          {
            customerWa,
            state: 'AWAITING_SERVICE',
            scheduledCloseId: null,
            expiresAtMs: Date.now() + sessionTimeoutMin * 60 * 1000,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        )
        .catch(() => {});

      return res.status(200).json({ replies: [{ message: menuText }] });
    }

    // Pelanggan memilih layanan tepat waktu -> batalkan jadwal pesan penutupan sesi di Fonnte
    if (isFonntePayload && prevScheduledId) {
      await cancelFonnteMessage(prevScheduledId);
    }
    await sessionRef
      .set(
        {
          customerWa,
          state: 'ORDERED',
          scheduledCloseId: null,
          expiresAtMs: 0,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      )
      .catch(() => {});

    // Cek jumlah kurir aktif yang benar-benar IDLE (ONLINE, kendaraan sesuai & tidak sedang antar order lain)
    const [onlineCouriersSnap, busyOrdersSnap] = await Promise.all([
      db
        .collection('couriers')
        .where('status', '==', 'ACTIVE')
        .where('isOnline', '==', true)
        .get(),
      db
        .collection('orders')
        .where('status', 'in', ['ACCEPTED', 'AT_PICKUP', 'ON_TRIP', 'ARRIVED'])
        .get(),
    ]);
    const busyCourierIds = new Set(
      busyOrdersSnap.docs
        .map((d) => String(d.data()?.courierId ?? '').trim())
        .filter((id) => id.length > 0),
    );
    const onlineCount = onlineCouriersSnap.docs.filter((d) => {
      const veh = String(d.data()?.vehicleType ?? 'MOTOR');
      return veh === selectedService.vehicleType && !busyCourierIds.has(d.id);
    }).length;

    // Ambil pengaturan tarif & wilayah default
    const fare = Number(settingsSnap.data()?.tariffMotorCity ?? 10000);
    const commPct = Number(settingsSnap.data()?.commissionPercent ?? 10);
    const commission = Math.round((fare * commPct) / 100);

    const areasSnap = await db
      .collection('serviceAreas')
      .where('active', '==', true)
      .limit(1)
      .get();
    const defaultArea = areasSnap.docs[0];
    const areaId = defaultArea?.id ?? 'pulau-nunukan';
    const areaName = String(defaultArea?.data()?.name ?? 'Pulau Nunukan');

    const code = generateOrderCode();
    const customerName = senderName.replace(/^\+/, '') || customerWa;
    const orderNote = `Pesanan WA: ${selectedService.label} — "${message.slice(0, 420)}"`;

    // Simpan / update data pelanggan
    await db
      .collection('customers')
      .doc(customerWa)
      .set(
        {
          waNumber: customerWa,
          name: customerName,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

    const isCharter = selectedService.serviceType === 'CHARTER';
    const initialStatus = isCharter ? 'PENDING_ADMIN' : 'SEARCHING';

    // Buat order masuk -> CHARTER masuk ke Admin (PENDING_ADMIN), lainnya langsung ke Kurir Idle (SEARCHING)
    await db.collection('orders').add({
      code,
      serviceType: selectedService.serviceType,
      vehicleType: selectedService.vehicleType,
      status: initialStatus,
      pickupAddress: 'Konfirmasi via WA pelanggan',
      pickupLat: 4.135,
      pickupLng: 117.665,
      dropoffAddress: 'Konfirmasi via WA pelanggan',
      dropoffLat: 4.142,
      dropoffLng: 117.672,
      distanceKm: 0,
      zoneClass: 'CITY',
      fare,
      shoppingTotal: 0,
      commission,
      courierNet: fare - commission,
      note: orderNote,
      charterSchedule: null,
      charterDuration: null,
      customerWa,
      customerName,
      courierId: null,
      courierName: null,
      areaId,
      areaName,
      payment: {
        timing: 'ON_DELIVERY',
        method: null,
        amount: fare,
        uniqueCode: 0,
        status: 'PENDING',
        markedBy: null,
        paidAt: null,
        flagged: false,
        flagNote: null,
      },
      items: [],
      settled: false,
      createdBy: isFonntePayload ? 'fonnte-gateway' : 'wa-autoresponder',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      completedAt: null,
    });

    // Mirror awal ke publicTracking agar pelanggan bisa langsung pantau
    await db
      .collection('publicTracking')
      .doc(code)
      .set(
        {
          code,
          status: initialStatus,
          serviceType: selectedService.serviceType,
          areaName,
          courierName: null,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      )
      .catch(() => {});

    const replyText = isCharter
      ? `Baik Kak, permintaan *${selectedService.label}* (Kode: *${code}*) sudah kami terima! ✅\n\nAdmin GasTech akan segera menghubungi Kakak lewat WhatsApp ini untuk mencocokkan jadwal antar-jemput, lama carteran (harian/mingguan/bulanan), kendaraan (Motor/Mobil), serta tarif kesepakatan ya Kak. 🙏\n\n📍 Pantau status pesanan:\nhttps://gastech.my.id/track?code=${code}`
      : onlineCount > 0
        ? `Baik Kak, pesanan *${selectedService.label}* (Kode: *${code}*) sudah kami terima! ✅\n\nSilakan menunggu sebentar ya Kak, kami sedang mencarikan kurir GasTech yang ready (*${onlineCount} kurir online*). Kurir kami akan segera menghubungi Kakak lewat WhatsApp ini untuk konfirmasi lokasi & detail pesanan. 🙏\n\n📍 Lacak posisi kurir realtime:\nhttps://gastech.my.id/track?code=${code}`
        : `Baik Kak, pesanan *${selectedService.label}* (Kode: *${code}*) sudah kami terima! ✅\n\nSilakan menunggu ya Kak, kami sedang mencarikan kurir GasTech yang ready. Begitu kurir siap, kurir kami akan langsung menghubungi Kakak lewat WhatsApp ini. 🙏\n\n📍 Pantau status pesanan:\nhttps://gastech.my.id/track?code=${code}`;

    if (isFonntePayload) {
      await sendViaFonnte(customerWa, replyText);
    }

    return res.status(200).json({
      replies: [{ message: replyText }],
    });
  } catch (err) {
    console.error('WA Webhook error:', err);
    const fallbackMessage =
      'Halo Kak! Selamat datang di *GasTech Nunukan* 🛵🚗. Pesan Anda sudah kami terima, admin kami akan segera membantu mencarikan kurir yang ready ya!';
    if (isFonntePayload && customerWa.length >= 9) {
      await sendViaFonnte(customerWa, fallbackMessage);
    }
    return res.status(200).json({
      replies: [{ message: fallbackMessage }],
    });
  }
}
