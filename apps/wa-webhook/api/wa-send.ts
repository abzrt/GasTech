import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

function initFirebase() {
  if (getApps().length === 0) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON belum diset di environment variables');
    initializeApp({ credential: cert(JSON.parse(raw)) });
  }
  return { auth: getAuth(), db: getFirestore() };
}

function normalizeWa(raw: string): string {
  let p = raw.replace(/[^0-9]/g, '');
  if (p.startsWith('0')) p = '62' + p.slice(1);
  else if (p.startsWith('8')) p = '62' + p;
  return p;
}

const ALLOWED_ORIGINS = new Set([
  'https://gastech.my.id',
  'https://www.gastech.my.id',
  'https://gastech-c1af5.web.app',
  'https://gastech-c1af5.firebaseapp.com',
  'http://localhost:3000',
]);

function setCors(req: VercelRequest, res: VercelResponse) {
  const origin = req.headers.origin ?? '';
  if (ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

async function verifyCaller(req: VercelRequest): Promise<{ uid: string; role: 'ADMIN' | 'COURIER' }> {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw new Error('UNAUTHORIZED');

  const { auth, db } = initFirebase();
  const decoded = await auth.verifyIdToken(token);
  const uid = decoded.uid;

  const adminSnap = await db.collection('admins').doc(uid).get();
  if (adminSnap.exists && adminSnap.data()?.active === true) {
    return { uid, role: 'ADMIN' };
  }

  const courierSnap = await db.collection('couriers').doc(uid).get();
  if (courierSnap.exists && courierSnap.data()?.status === 'ACTIVE') {
    return { uid, role: 'COURIER' };
  }

  throw new Error('FORBIDDEN');
}

async function sendFonnteMessage(params: {
  token: string;
  target: string;
  message: string;
  delay?: string;
  url?: string;
}) {
  const form = new URLSearchParams();
  form.set('target', params.target);
  form.set('message', params.message);
  form.set('countryCode', '62');
  if (params.delay) form.set('delay', params.delay);
  if (params.url) form.set('url', params.url);

  const resp = await fetch('https://api.fonnte.com/send', {
    method: 'POST',
    headers: {
      Authorization: params.token,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: resp.ok && data.status !== false, data };
}

const SERVICE_LABEL: Record<string, string> = {
  RIDE: 'Ojek / Antar Penumpang',
  SEND: 'Kirim Barang',
  SHOP: 'Jastip / Titip Beli',
  CHARTER: 'Carteran / Antar Jemput Sekolah',
};

function formatRupiah(amount: number): string {
  const n = Math.round(Number.isFinite(amount) ? amount : 0);
  return 'Rp' + n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();

  const fonnteToken = (process.env.FONNTE_TOKEN ?? '').trim();

  // Autentikasi wajib pakai Firebase ID Token (Admin atau Kurir Aktif)
  let caller: { uid: string; role: 'ADMIN' | 'COURIER' };
  try {
    caller = await verifyCaller(req);
  } catch (err) {
    const code = err instanceof Error && err.message === 'FORBIDDEN' ? 403 : 401;
    return res.status(code).json({ ok: false, error: 'Akses ditolak. Login ulang terlebih dahulu.' });
  }

  // GET: Cek status koneksi perangkat Fonnte
  if (req.method === 'GET') {
    if (!fonnteToken) {
      return res.status(200).json({
        ok: true,
        configured: false,
        connected: false,
        reason: 'FONNTE_TOKEN belum diisi di Environment Variables Vercel.',
      });
    }
    try {
      const resp = await fetch('https://api.fonnte.com/device', {
        method: 'POST',
        headers: { Authorization: fonnteToken },
      });
      const json = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      return res.status(200).json({
        ok: true,
        configured: true,
        connected: json.device_status === 'connect',
        device: json.device ?? null,
        name: json.name ?? null,
        quota: json.quota ?? null,
        expired: json.expired ?? null,
        rawStatus: json.device_status ?? json.reason ?? 'unknown',
      });
    } catch (err) {
      return res.status(502).json({
        ok: false,
        configured: true,
        connected: false,
        error: err instanceof Error ? err.message : 'Gagal menghubungi server Fonnte',
      });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!fonnteToken) {
    return res.status(500).json({
      ok: false,
      error: 'FONNTE_TOKEN belum dikonfigurasi di Environment Variables Vercel.',
    });
  }

  const body = (req.body ?? {}) as {
    action?: string;
    orderId?: string;
    to?: string;
    message?: string;
    delay?: string;
    imageUrl?: string;
  };

  // Mode khusus: Kurir menekan "Sampai di Tujuan" -> kirim rincian nota + barcode QRIS kurir otomatis
  if (body.action === 'order-arrived' && body.orderId) {
    try {
      const { db } = initFirebase();
      const orderSnap = await db.collection('orders').doc(String(body.orderId)).get();
      if (!orderSnap.exists) {
        return res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
      }
      const o = orderSnap.data() ?? {};
      const customerWa = normalizeWa(String(o.customerWa ?? ''));
      if (customerWa.length < 9) {
        return res.status(400).json({ ok: false, error: 'Nomor WA pelanggan tidak valid.' });
      }

      const courierUid = String(o.courierId ?? caller.uid ?? '').trim();
      let hasCourierQris = false;
      let courierName = String(o.courierName ?? 'Kurir GasTech');
      if (courierUid) {
        const cSnap = await db.collection('couriers').doc(courierUid).get();
        if (cSnap.exists) {
          hasCourierQris = Boolean(String(cSnap.data()?.qrisImageUrl ?? '').trim());
          if (!o.courierName && cSnap.data()?.name) {
            courierName = String(cSnap.data()?.name);
          }
        }
      }

      const host = req.headers.host || 'gastech-wa-webhook.vercel.app';
      const proto = host.includes('localhost') ? 'http' : 'https';
      const qrisPublicUrl = hasCourierQris
        ? `${proto}://${host}/api/qris?uid=${encodeURIComponent(courierUid)}`
        : 'https://gastech.my.id/qris-admin.jpg';

      const code = String(o.code ?? '-');
      const svcLabel = SERVICE_LABEL[String(o.serviceType ?? 'RIDE')] ?? 'Kurir GasTech';
      const vehicleLabel = o.vehicleType === 'CAR' ? 'Mobil' : 'Motor';
      const fare = Number(o.fare ?? 0);
      const shoppingTotal = Number(o.shoppingTotal ?? 0);
      const payment = (o.payment ?? {}) as Record<string, unknown>;
      const total = Number(payment.amount ?? fare + shoppingTotal);
      const isPaid = payment.status === 'PAID';
      const items = Array.isArray(o.items) ? (o.items as Array<Record<string, unknown>>) : [];

      const lines = [
        `✅ *KURIR SUDAH SAMPAI DI TUJUAN!*`,
        `Terima kasih telah menggunakan *GasTech Nunukan* 🛵`,
        ``,
        `🧾 *RINCIAN NOTA GASTECH*`,
        `• Kode Order: *${code}*`,
        `• Layanan: ${svcLabel} (${vehicleLabel})`,
        `• Pelanggan: ${String(o.customerName ?? '-')}`,
        `• Kurir: ${courierName}`,
        `• Jemput: ${String(o.pickupAddress ?? '-')}`,
        `• Tujuan: ${String(o.dropoffAddress ?? '-')}`,
        `• Ongkos Kirim: ${formatRupiah(fare)}`,
      ];

      if (shoppingTotal > 0) {
        lines.push(`• Belanja Jastip: ${formatRupiah(shoppingTotal)}`);
        for (const it of items) {
          const nm = String(it.name ?? '').trim();
          if (nm) lines.push(`  - ${nm} x${Number(it.qty ?? 1)}`);
        }
      }

      lines.push(`• *TOTAL BAYAR: ${formatRupiah(total)}*`);
      lines.push(
        `• Status Pembayaran: ${isPaid ? `LUNAS (${String(payment.method ?? 'QRIS')})` : 'Belum Lunas'}`,
      );

      if (!isPaid) {
        lines.push(
          ``,
          `💳 *Pembayaran QRIS / Tunai:*`,
          hasCourierQris
            ? `Silakan scan barcode QRIS *${courierName}* di atas, atau bayar tunai langsung ke kurir.`
            : `Silakan scan barcode QRIS *GasTech* di atas, atau bayar tunai langsung ke kurir.`,
          `🔗 Link Barcode QRIS: ${qrisPublicUrl}`,
        );
      }

      const receiptText = lines.join('\n');

      // Coba kirim beserta gambar barcode QRIS dulu (didukung paket Fonnte All Feature)
      let result = await sendFonnteMessage({
        token: fonnteToken,
        target: customerWa,
        message: receiptText,
        url: isPaid ? undefined : qrisPublicUrl,
      });

      // Fallback otomatis: jika paket Fonnte Free / Text-Only menolak lampiran gambar, kirim teks + link QRIS
      let sentWithImage = !isPaid && result.ok;
      if (!result.ok && !isPaid) {
        result = await sendFonnteMessage({
          token: fonnteToken,
          target: customerWa,
          message: receiptText,
        });
        sentWithImage = false;
      }

      if (!result.ok) {
        return res.status(502).json({
          ok: false,
          error: String(result.data.reason ?? result.data.detail ?? 'Fonnte gagal mengirim nota'),
          data: result.data,
        });
      }

      return res.status(200).json({
        ok: true,
        sentWithImage,
        qrisUrl: qrisPublicUrl,
        data: result.data,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal mengirim nota otomatis',
      });
    }
  }

  const target = normalizeWa(String(body.to ?? ''));
  const message = String(body.message ?? '').trim();

  if (target.length < 9 || !message) {
    return res.status(400).json({ ok: false, error: 'Nomor tujuan dan isi pesan wajib diisi.' });
  }

  if (message.length > 2500) {
    return res.status(400).json({ ok: false, error: 'Pesan terlalu panjang (maks. 2500 karakter).' });
  }

  try {
    const result = await sendFonnteMessage({
      token: fonnteToken,
      target,
      message,
      delay: body.delay ?? (caller.role === 'ADMIN' ? '2' : undefined),
      url: body.imageUrl,
    });

    if (!result.ok) {
      return res.status(502).json({
        ok: false,
        error: String(result.data.reason ?? result.data.detail ?? 'Fonnte gagal mengirim pesan'),
        data: result.data,
      });
    }
    return res.status(200).json({ ok: true, data: result.data });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal mengirim pesan WhatsApp',
    });
  }
}
