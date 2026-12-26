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
}) {
  const form = new URLSearchParams();
  form.set('target', params.target);
  form.set('message', params.message);
  form.set('countryCode', '62');
  if (params.delay) form.set('delay', params.delay);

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
    to?: string;
    message?: string;
    delay?: string;
  };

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
