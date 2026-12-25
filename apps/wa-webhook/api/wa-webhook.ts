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
  const now = new Date();
  const y = String(now.getFullYear()).slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `GT-${y}${m}${d}-${rand}`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'GET') {
    return res.status(200).json({ status: 'ok', service: 'GasTech AutoResponder WA Webhook' });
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

  try {
    const body = req.body ?? {};
    const q = body.query ?? {};
    const isGroup = Boolean(q.isGroup);
    const senderRaw = String(q.sender ?? '').trim();
    const message = String(q.message ?? '').trim();

    // Abaikan pesan grup atau pesan kosong
    if (isGroup || !senderRaw || !message) {
      return res.status(200).json({ replies: [] });
    }

    const customerWa = normalizeWa(senderRaw);
    if (customerWa.length < 9) {
      return res.status(200).json({ replies: [] });
    }

    const db = getDb();

    // Cek apakah pelanggan sudah punya order aktif (mencegah spam / duplikat order)
    const activeSnap = await db
      .collection('orders')
      .where('customerWa', '==', customerWa)
      .where('status', 'in', ['WAITING_PAYMENT', 'SEARCHING', 'ACCEPTED', 'AT_PICKUP', 'ON_TRIP', 'ARRIVED'])
      .limit(1)
      .get();

    if (!activeSnap.empty) {
      // Sudah ada order aktif — jangan buat order baru dan jangan balas berulang
      return res.status(200).json({ replies: [] });
    }

    // Cek jumlah kurir aktif yang sedang ONLINE
    const onlineCouriersSnap = await db
      .collection('couriers')
      .where('status', '==', 'ACTIVE')
      .where('isOnline', '==', true)
      .get();
    const onlineCount = onlineCouriersSnap.size;

    // Ambil pengaturan tarif & wilayah default
    const settingsSnap = await db.collection('settings').doc('app').get();
    const fare = Number(settingsSnap.data()?.tariffMotorCity ?? 10000);
    const commPct = Number(settingsSnap.data()?.commissionPercent ?? 2);
    const commission = Math.round((fare * commPct) / 100);

    const areasSnap = await db.collection('serviceAreas').where('active', '==', true).limit(1).get();
    const defaultArea = areasSnap.docs[0];
    const areaId = defaultArea?.id ?? 'pulau-nunukan';
    const areaName = String(defaultArea?.data()?.name ?? 'Pulau Nunukan');

    const code = generateOrderCode();
    const customerName = senderRaw.replace(/^\+/, '');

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

    // Buat order masuk (SEARCHING) -> langsung muncul realtime di APK semua kurir ONLINE
    await db.collection('orders').add({
      code,
      serviceType: 'RIDE',
      vehicleType: 'MOTOR',
      status: 'SEARCHING',
      pickupAddress: 'Sesuai chat WA pelanggan',
      pickupLat: 4.135,
      pickupLng: 117.665,
      dropoffAddress: 'Sesuai chat WA pelanggan',
      dropoffLat: 4.142,
      dropoffLng: 117.672,
      distanceKm: 0,
      zoneClass: 'CITY',
      fare,
      shoppingTotal: 0,
      commission,
      courierNet: fare - commission,
      note: message.slice(0, 500),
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
      createdBy: 'wa-autoresponder',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      completedAt: null,
    });

    const replyText =
      onlineCount > 0
        ? `Halo Kak! Selamat datang di *GasTech Nunukan* 🛵🚗\n\nPesan Anda sudah kami terima (Kode: *${code}*). Saat ini ada *${onlineCount} kurir ready* yang sedang online — sistem kami sudah meneruskan nomor WA Anda ke kurir agar segera menghubungi Kakak.\n\nMohon ditunggu sebentar ya Kak! 🙏`
        : `Halo Kak! Selamat datang di *GasTech Nunukan* 🛵🚗\n\nPesan Anda sudah kami terima (Kode: *${code}*). Saat ini semua kurir sedang sibuk/offline — begitu ada kurir yang ready, kurir atau admin kami akan segera menghubungi Kakak ya! 🙏`;

    return res.status(200).json({
      replies: [{ message: replyText }],
    });
  } catch (err) {
    console.error('WA Webhook error:', err);
    return res.status(200).json({
      replies: [
        {
          message:
            'Halo Kak! Selamat datang di *GasTech Nunukan* 🛵🚗. Pesan Anda sudah kami terima, admin kami akan segera membantu mencarikan kurir yang ready ya!',
        },
      ],
    });
  }
}
