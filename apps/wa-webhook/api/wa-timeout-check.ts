import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';

const META_API_VERSION = (process.env.META_WA_API_VERSION ?? 'v21.0').trim() || 'v21.0';
const TIMEOUT_MINUTES = 10;

function getDb() {
  if (getApps().length === 0) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON belum diset');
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

async function sendWaMessage(target: string, message: string): Promise<boolean> {
  const metaToken = (process.env.META_WA_TOKEN ?? '').trim();
  const metaPhoneId = (process.env.META_WA_PHONE_NUMBER_ID ?? '').trim();

  if (metaToken && metaPhoneId) {
    const resp = await fetch(
      `https://graph.facebook.com/${META_API_VERSION}/${metaPhoneId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${metaToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: target,
          type: 'text',
          text: { preview_url: false, body: message },
        }),
      },
    ).catch(() => null);
    return Boolean(resp && resp.ok);
  }

  const fonnteToken = (process.env.FONNTE_TOKEN ?? '').trim();
  if (fonnteToken) {
    const form = new URLSearchParams();
    form.set('target', target);
    form.set('message', message);
    form.set('countryCode', '62');
    const resp = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: {
        Authorization: fonnteToken,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    }).catch(() => null);
    return Boolean(resp && resp.ok);
  }

  return false;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const expectedSecret = (process.env.CRON_SECRET ?? '').trim();
  const givenSecret =
    (typeof req.query.secret === 'string' ? req.query.secret : '') ||
    (req.headers['x-cron-secret'] as string | undefined) ||
    '';
  if (expectedSecret && givenSecret !== expectedSecret) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }

  try {
    const db = getDb();
    const nowMs = Date.now();
    const cutoffMs = nowMs - TIMEOUT_MINUTES * 60 * 1000;

    // Query semua order yang masih SEARCHING (single-field index, tanpa composite index)
    const snap = await db.collection('orders').where('status', '==', 'SEARCHING').limit(50).get();

    const notifiedCodes: string[] = [];
    for (const docSnap of snap.docs) {
      const o = docSnap.data();
      if (o.courierId || o.timeoutNotified === true) continue;

      const createdAt = o.createdAt as Timestamp | undefined;
      if (!createdAt || typeof createdAt.toMillis !== 'function') continue;
      if (createdAt.toMillis() > cutoffMs) continue;

      const code = String(o.code ?? docSnap.id);
      const customerWa = normalizeWa(String(o.customerWa ?? ''));

      // Tandai CANCELLED + timeoutNotified terlebih dahulu agar tidak pernah kirim dobel
      await docSnap.ref.update({
        status: 'CANCELLED',
        timeoutNotified: true,
        updatedAt: FieldValue.serverTimestamp(),
      });

      await db
        .collection('publicTracking')
        .doc(code)
        .set(
          {
            status: 'CANCELLED',
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        )
        .catch(() => {});

      if (customerWa.length >= 9) {
        const msg =
          `Maaf Kak 🙏 saat ini kurir *GasTech Nunukan* sedang off / belum tersedia sehingga pesanan *${code}* belum dapat diambil dalam ${TIMEOUT_MINUTES} menit.\n\n` +
          `Pesanan otomatis kami batalkan agar Kakak tidak menunggu terlalu lama. Silakan coba pesan kembali beberapa saat lagi ya Kak! 🛵`;
        await sendWaMessage(customerWa, msg);
      }

      notifiedCodes.push(code);
    }

    return res.status(200).json({
      ok: true,
      checked: snap.size,
      timedOutCount: notifiedCodes.length,
      timedOutCodes: notifiedCodes,
    });
  } catch (err) {
    console.error('wa-timeout-check error:', err);
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Internal error',
    });
  }
}
