import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const FALLBACK_ADMIN_QRIS = 'https://gastech.my.id/qris-admin.jpg';

function getDb() {
  if (getApps().length === 0) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON belum diset');
    initializeApp({ credential: cert(JSON.parse(raw)) });
  }
  return getFirestore();
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const uid = typeof req.query.uid === 'string' ? req.query.uid.trim() : '';
  if (!uid) {
    return res.redirect(302, FALLBACK_ADMIN_QRIS);
  }

  try {
    const db = getDb();
    const snap = await db.collection('couriers').doc(uid).get();
    const raw = String(snap.data()?.qrisImageUrl ?? '').trim();

    if (!raw) {
      return res.redirect(302, FALLBACK_ADMIN_QRIS);
    }

    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      return res.redirect(302, raw);
    }

    // Parse data URI: data:image/jpeg;base64,...
    const match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (match) {
      const mime = match[1];
      const buf = Buffer.from(match[2], 'base64');
      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(200).send(buf);
    }

    return res.redirect(302, FALLBACK_ADMIN_QRIS);
  } catch (err) {
    console.error('QRIS endpoint error:', err);
    return res.redirect(302, FALLBACK_ADMIN_QRIS);
  }
}
