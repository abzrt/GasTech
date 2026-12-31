import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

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

const META_API_VERSION = (process.env.META_WA_API_VERSION ?? 'v21.0').trim() || 'v21.0';

function getMetaConfig() {
  const token = (process.env.META_WA_TOKEN ?? '').trim();
  const phoneNumberId = (process.env.META_WA_PHONE_NUMBER_ID ?? '').trim();
  return {
    enabled: Boolean(token && phoneNumberId),
    token,
    phoneNumberId,
  };
}

async function sendMetaCloudMessage(params: {
  token: string;
  phoneNumberId: string;
  target: string;
  message: string;
  imageUrl?: string;
}) {
  const endpoint = `https://graph.facebook.com/${META_API_VERSION}/${params.phoneNumberId}/messages`;

  // Jika ada gambar (barcode QRIS) & caption <= 1020 karakter, kirim 1 pesan gambar + caption langsung
  if (params.imageUrl) {
    const caption = params.message.length <= 1020 ? params.message : params.message.slice(0, 1000) + '...';
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: params.target,
        type: 'image',
        image: {
          link: params.imageUrl,
          caption,
        },
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (resp.ok && !data.error) {
      return { ok: true, sentWithImage: true, data };
    }
    console.error('Meta WA image send failed, fallback to text:', resp.status, data);
  }

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: params.target,
      type: 'text',
      text: { preview_url: true, body: params.message },
    }),
  });
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: resp.ok && !data.error, sentWithImage: false, data };
}

async function sendMetaCloudBase64Image(params: {
  token: string;
  phoneNumberId: string;
  target: string;
  caption: string;
  imageBase64: string;
}) {
  const match = params.imageBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    return { ok: false, data: { error: { message: 'Format gambar Base64 tidak valid' } } };
  }
  const mime = match[1];
  const ext = mime.includes('png') ? 'png' : 'jpg';
  const bytes = Buffer.from(match[2], 'base64');

  // 1. Upload media langsung ke Meta WhatsApp Media API (Gratis)
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mime);
  form.append('file', new Blob([bytes], { type: mime }), `chat-photo.${ext}`);

  const uploadResp = await fetch(
    `https://graph.facebook.com/${META_API_VERSION}/${params.phoneNumberId}/media`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${params.token}` },
      body: form,
    },
  );
  const uploadData = (await uploadResp.json().catch(() => ({}))) as Record<string, unknown>;
  const mediaId = String(uploadData.id ?? '').trim();
  if (!uploadResp.ok || !mediaId) {
    return { ok: false, data: uploadData };
  }

  // 2. Kirim pesan gambar memakai media_id ke WA customer
  const sendResp = await fetch(
    `https://graph.facebook.com/${META_API_VERSION}/${params.phoneNumberId}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: params.target,
        type: 'image',
        image: {
          id: mediaId,
          caption: params.caption.slice(0, 1020),
        },
      }),
    },
  );
  const sendData = (await sendResp.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: sendResp.ok && !sendData.error, data: sendData };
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

  const metaCfg = getMetaConfig();
  const fonnteToken = (process.env.FONNTE_TOKEN ?? '').trim();

  // Autentikasi wajib pakai Firebase ID Token (Admin atau Kurir Aktif)
  let caller: { uid: string; role: 'ADMIN' | 'COURIER' };
  try {
    caller = await verifyCaller(req);
  } catch (err) {
    const code = err instanceof Error && err.message === 'FORBIDDEN' ? 403 : 401;
    return res.status(code).json({ ok: false, error: 'Akses ditolak. Login ulang terlebih dahulu.' });
  }

  // GET: Cek status koneksi (Prioritas Meta Cloud API, fallback Fonnte)
  if (req.method === 'GET') {
    if (metaCfg.enabled) {
      try {
        const resp = await fetch(
          `https://graph.facebook.com/${META_API_VERSION}/${metaCfg.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`,
          { headers: { Authorization: `Bearer ${metaCfg.token}` } },
        );
        const json = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
        const ok = resp.ok && !json.error;

        // Pastikan WABA (WhatsApp Business Account) otomatis berlangganan webhook ke App ini
        let webhookSubscribed: boolean | null = null;
        let wabaId = String(process.env.META_WA_WABA_ID ?? '').trim();

        // Ambil WABA ID otomatis dari granular_scopes milik System User Token
        if (ok && !wabaId) {
          const debugResp = await fetch(
            `https://graph.facebook.com/${META_API_VERSION}/debug_token?input_token=${encodeURIComponent(metaCfg.token)}`,
            { headers: { Authorization: `Bearer ${metaCfg.token}` } },
          ).catch(() => null);
          const debugJson = (await debugResp?.json().catch(() => ({}))) as Record<string, unknown> | undefined;
          const granular = (
            (debugJson?.data as Record<string, unknown> | undefined)?.granular_scopes as
              | Array<Record<string, unknown>>
              | undefined
          ) ?? [];
          for (const g of granular) {
            if (
              (g.scope === 'whatsapp_business_messaging' || g.scope === 'whatsapp_business_management') &&
              Array.isArray(g.target_ids) &&
              g.target_ids.length > 0
            ) {
              wabaId = String(g.target_ids[0]);
              break;
            }
          }
        }

        if (ok && wabaId) {
          const subResp = await fetch(
            `https://graph.facebook.com/${META_API_VERSION}/${wabaId}/subscribed_apps`,
            {
              method: 'POST',
              headers: { Authorization: `Bearer ${metaCfg.token}` },
            },
          ).catch(() => null);
          const subJson = (await subResp?.json().catch(() => ({}))) as Record<string, unknown> | undefined;
          webhookSubscribed = Boolean(subResp?.ok && subJson?.success === true);
          console.log('Meta WABA subscribed_apps:', { wabaId, webhookSubscribed, subJson });
        }

        return res.status(200).json({
          ok: true,
          provider: 'meta-cloud-api',
          configured: true,
          connected: ok,
          device: json.display_phone_number ?? metaCfg.phoneNumberId,
          name: json.verified_name ?? 'WhatsApp Cloud API (Meta)',
          quota:
            webhookSubscribed === true
              ? 'Unlimited • Webhook WABA Aktif'
              : 'Unlimited (Service 24 Jam Gratis)',
          expired: 'Resmi Meta Cloud API',
          wabaId: wabaId || null,
          webhookSubscribed,
          rawStatus: ok ? 'connected' : String((json.error as Record<string, unknown> | undefined)?.message ?? 'error'),
        });
      } catch (err) {
        return res.status(502).json({
          ok: false,
          provider: 'meta-cloud-api',
          configured: true,
          connected: false,
          error: err instanceof Error ? err.message : 'Gagal menghubungi Meta Graph API',
        });
      }
    }

    if (!fonnteToken) {
      return res.status(200).json({
        ok: true,
        configured: false,
        connected: false,
        reason: 'META_WA_TOKEN / FONNTE_TOKEN belum diisi di Environment Variables Vercel.',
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

  if (!metaCfg.enabled && !fonnteToken) {
    return res.status(500).json({
      ok: false,
      error: 'META_WA_TOKEN atau FONNTE_TOKEN belum dikonfigurasi di Environment Variables Vercel.',
    });
  }

  const body = (req.body ?? {}) as {
    action?: string;
    orderId?: string;
    courierId?: string;
    vehicleType?: string;
    orderCode?: string;
    title?: string;
    to?: string;
    message?: string;
    delay?: string;
    imageUrl?: string;
    imageBase64?: string;
    locationUrl?: string;
  };

  // Mode khusus: Push Notification FCM Mengambang (Heads-Up) ke HP Kurir saat Admin kirim Chat
  if (body.action === 'push-courier-chat' && body.courierId) {
    if (caller.role !== 'ADMIN') {
      return res.status(403).json({ ok: false, error: 'Hanya Admin yang boleh mengirim push chat.' });
    }
    try {
      const { db } = initFirebase();
      const cSnap = await db.collection('couriers').doc(String(body.courierId)).get();
      const fcmToken = String(cSnap.data()?.fcmToken ?? '').trim();
      if (!fcmToken) {
        return res.status(200).json({ ok: true, pushed: false, reason: 'Kurir belum memiliki fcmToken.' });
      }
      const title = String(body.title ?? '💬 Pesan Baru dari Admin GasTech').trim();
      const msgBody = String(body.message ?? 'Buka aplikasi untuk membalas pesan admin.').trim();
      await getMessaging().send({
        token: fcmToken,
        notification: {
          title,
          body: msgBody,
        },
        android: {
          priority: 'high',
          notification: {
            channelId: 'gastech_chat_sound_v3',
            icon: 'ic_stat_gastech',
            color: '#D32F2F',
            sound: 'gastech_notif',
            defaultVibrateTimings: true,
            priority: 'max',
            visibility: 'public',
          },
        },
        data: {
          type: 'admin_chat',
          title,
          body: msgBody,
        },
      });
      return res.status(200).json({ ok: true, pushed: true });
    } catch (err) {
      return res.status(200).json({
        ok: false,
        pushed: false,
        error: err instanceof Error ? err.message : 'Gagal kirim FCM push',
      });
    }
  }

  // Mode khusus: Push Notification FCM Mengambang (Heads-Up) ke Kurir saat Order Baru / Ditugaskan dari Web Admin
  if (body.action === 'push-order-alert') {
    if (caller.role !== 'ADMIN') {
      return res.status(403).json({ ok: false, error: 'Hanya Admin yang boleh mengirim push order.' });
    }
    try {
      const { db } = initFirebase();
      const title = String(body.title ?? '🛵 Orderan Baru Masuk!').trim();
      const msgBody = String(
        body.message ?? 'Segera buka GasTech Kurir untuk menerima orderan baru!',
      ).trim();
      const orderCode = String(body.orderCode ?? '').trim();

      const tokens: string[] = [];
      if (body.courierId) {
        const cSnap = await db.collection('couriers').doc(String(body.courierId)).get();
        const t = String(cSnap.data()?.fcmToken ?? '').trim();
        if (t.length > 20) tokens.push(t);
      } else {
        const [onlineSnap, busySnap] = await Promise.all([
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
        const busyIds = new Set(
          busySnap.docs
            .map((d) => String(d.data()?.courierId ?? '').trim())
            .filter(Boolean),
        );
        const targetVeh = String(body.vehicleType ?? '').trim();
        for (const d of onlineSnap.docs) {
          if (busyIds.has(d.id)) continue;
          const cd = d.data();
          if (targetVeh && String(cd?.vehicleType ?? 'MOTOR') !== targetVeh) continue;
          const t = String(cd?.fcmToken ?? '').trim();
          if (t.length > 20) tokens.push(t);
        }
      }

      if (tokens.length === 0) {
        return res.status(200).json({ ok: true, pushed: 0 });
      }

      const result = await getMessaging().sendEachForMulticast({
        tokens,
        notification: { title, body: msgBody },
        android: {
          priority: 'high',
          notification: {
            channelId: 'gastech_orders_sound_v3',
            icon: 'ic_stat_gastech',
            color: '#D32F2F',
            sound: 'gastech_notif',
            defaultVibrateTimings: true,
            priority: 'max',
            visibility: 'public',
          },
        },
        data: {
          type: 'new_order',
          orderCode,
          title,
          body: msgBody,
        },
      });
      return res.status(200).json({ ok: true, pushed: result.successCount });
    } catch (err) {
      return res.status(200).json({
        ok: false,
        pushed: 0,
        error: err instanceof Error ? err.message : 'Gagal kirim FCM push order',
      });
    }
  }

  // Mode khusus: Ping GPS On-Demand (Silent Data FCM) saat Admin klik Refresh Tracker — hemat >99% kuota Firestore!
  if (body.action === 'ping-couriers-gps') {
    if (caller.role !== 'ADMIN') {
      return res.status(403).json({ ok: false, error: 'Hanya Admin yang boleh meminta ping GPS kurir.' });
    }
    try {
      const { db } = initFirebase();
      const onlineSnap = await db
        .collection('couriers')
        .where('status', '==', 'ACTIVE')
        .where('isOnline', '==', true)
        .get();
      const tokens = onlineSnap.docs
        .map((d) => String(d.data()?.fcmToken ?? '').trim())
        .filter((t) => t.length > 20);
      if (tokens.length === 0) {
        return res.status(200).json({ ok: true, pinged: 0 });
      }
      const result = await getMessaging().sendEachForMulticast({
        tokens,
        android: {
          priority: 'high',
        },
        data: {
          type: 'gps_ping',
          requestedAt: String(Date.now()),
        },
      });
      return res.status(200).json({ ok: true, pinged: result.successCount });
    } catch (err) {
      return res.status(200).json({
        ok: false,
        pinged: 0,
        error: err instanceof Error ? err.message : 'Gagal kirim ping GPS kurir',
      });
    }
  }

  // Mode khusus 0: Chat Relay (Kurir / Admin kirim pesan/foto/lokasi dari APK/Web -> diteruskan via Bot Resmi ke WA Customer)
  if (body.action === 'order-chat' && body.orderId) {
    try {
      const text = String(body.message ?? '').trim();
      const locationUrl = String(body.locationUrl ?? '').trim();
      const imageBase64 = String(body.imageBase64 ?? '').trim();
      if (!text && !locationUrl && !imageBase64) {
        return res.status(400).json({ ok: false, error: 'Pesan atau foto tidak boleh kosong.' });
      }
      if (imageBase64.length > 450 * 1024) {
        return res.status(400).json({ ok: false, error: 'Ukuran foto terlalu besar (maks. ~300KB).' });
      }
      const { db } = initFirebase();
      const orderRef = db.collection('orders').doc(String(body.orderId));
      const orderSnap = await orderRef.get();
      if (!orderSnap.exists) {
        return res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
      }
      const o = orderSnap.data() ?? {};
      const orderStatus = String(o.status ?? '');
      if (orderStatus === 'COMPLETED' || orderStatus === 'CANCELLED') {
        return res.status(403).json({
          ok: false,
          error: 'Sesi chat otomatis ditutup karena pesanan sudah selesai atau dibatalkan.',
        });
      }
      if (caller.role === 'COURIER' && String(o.courierId ?? '') !== caller.uid) {
        return res.status(403).json({ ok: false, error: 'Order bukan milik kurir ini.' });
      }
      const customerWa = normalizeWa(String(o.customerWa ?? ''));
      if (customerWa.length < 9) {
        return res.status(400).json({ ok: false, error: 'Nomor WA pelanggan tidak valid.' });
      }

      const code = String(o.code ?? '-');
      const senderLabel =
        caller.role === 'ADMIN'
          ? 'Admin GasTech'
          : String(o.courierName ?? 'Kurir GasTech');
      const prefix =
        caller.role === 'ADMIN'
          ? `🛡️ *Admin GasTech (${code}):*`
          : `🛵 *Kurir ${senderLabel} (${code}):*`;
      const waText = locationUrl
        ? `${prefix}\n${text || 'Berikut lokasi saya saat ini:'}\n${locationUrl}`
        : text
          ? `${prefix}\n${text}`
          : `${prefix}\n📷 Foto dari kurir`;

      let sendOk = false;
      let sendData: Record<string, unknown> = {};
      if (metaCfg.enabled) {
        if (imageBase64) {
          const imgRes = await sendMetaCloudBase64Image({
            token: metaCfg.token,
            phoneNumberId: metaCfg.phoneNumberId,
            target: customerWa,
            caption: waText,
            imageBase64,
          });
          sendOk = imgRes.ok;
          sendData = imgRes.data;
        } else {
          const metaRes = await sendMetaCloudMessage({
            token: metaCfg.token,
            phoneNumberId: metaCfg.phoneNumberId,
            target: customerWa,
            message: waText,
          });
          sendOk = metaRes.ok;
          sendData = metaRes.data;
        }
      } else {
        const fonnteRes = await sendFonnteMessage({
          token: fonnteToken,
          target: customerWa,
          message: waText,
        });
        sendOk = fonnteRes.ok;
        sendData = fonnteRes.data;
      }

      if (!sendOk) {
        return res.status(502).json({ ok: false, error: 'Gagal meneruskan pesan ke WA pelanggan', data: sendData });
      }

      await orderRef.collection('chatMessages').add({
        sender: caller.role === 'ADMIN' ? 'ADMIN' : 'COURIER',
        senderName: senderLabel,
        text: (text || (imageBase64 ? '📷 Foto dikirim' : '📍 Lokasi saya dibagikan')).slice(0, 1500),
        ...(locationUrl ? { locationUrl } : {}),
        ...(imageBase64 ? { imageBase64 } : {}),
        createdAt: FieldValue.serverTimestamp(),
      });
      await orderRef
        .update({
          courierUnreadChat: 0,
          updatedAt: FieldValue.serverTimestamp(),
        })
        .catch(() => {});

      return res.status(200).json({ ok: true, data: sendData });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal mengirim chat relay',
      });
    }
  }

  // Mode khusus 1: Kurir menerima order (ACCEPTED) -> kirim info nama kurir, kendaraan & link tracking
  if (body.action === 'order-accepted' && body.orderId) {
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
      let courierName = String(o.courierName ?? 'Kurir GasTech');
      let courierPlate = '';
      let courierVehicleName = '';
      let courierPhone = '';
      if (courierUid) {
        const cSnap = await db.collection('couriers').doc(courierUid).get();
        if (cSnap.exists) {
          const cd = cSnap.data() ?? {};
          if (cd.name) courierName = String(cd.name);
          if (cd.plate) courierPlate = String(cd.plate);
          if (cd.vehicleName) courierVehicleName = String(cd.vehicleName);
          if (cd.phone) courierPhone = String(cd.phone);
        }
      }

      const code = String(o.code ?? '-');
      const svcLabel = SERVICE_LABEL[String(o.serviceType ?? 'RIDE')] ?? 'Kurir GasTech';
      const vehicleTypeLabel = o.vehicleType === 'CAR' ? 'Mobil' : 'Motor';
      const vehicleDesc = [vehicleTypeLabel, courierVehicleName, courierPlate ? `(${courierPlate})` : '']
        .filter(Boolean)
        .join(' ');

      const lines = [
        `🛵 *KURIR DITEMUKAN!*`,
        `Pesanan *${code}* (${svcLabel}) sudah diterima oleh kurir GasTech:`,
        ``,
        `• Kurir: *${courierName}*`,
        `• Kendaraan: ${vehicleDesc}`,
        ``,
        `💬 Kakak bisa langsung balas pesan di chat WhatsApp ini (termasuk kirim *Share Lokasi*) — pesan Kakak otomatis diteruskan ke kurir kami! 🙏`,
        `📍 Lacak posisi kurir realtime:`,
        `https://gastech.my.id/track?code=${code}`,
      ];
      const msgText = lines.join('\n');

      if (metaCfg.enabled) {
        const metaRes = await sendMetaCloudMessage({
          token: metaCfg.token,
          phoneNumberId: metaCfg.phoneNumberId,
          target: customerWa,
          message: msgText,
        });
        if (!metaRes.ok) {
          return res.status(502).json({ ok: false, error: 'Gagal kirim notif ACCEPTED', data: metaRes.data });
        }
        return res.status(200).json({ ok: true, provider: 'meta-cloud-api', data: metaRes.data });
      }
      const fonnteRes = await sendFonnteMessage({ token: fonnteToken, target: customerWa, message: msgText });
      return res.status(fonnteRes.ok ? 200 : 502).json({ ok: fonnteRes.ok, data: fonnteRes.data });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal mengirim notif kurir diterima',
      });
    }
  }

  // Mode khusus 2: Order selesai & lunas (COMPLETED) -> ucapan terima kasih + link rating bintang
  if (body.action === 'order-completed' && body.orderId) {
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

      const code = String(o.code ?? '-');
      const courierName = String(o.courierName ?? 'Kurir GasTech');
      const payment = (o.payment ?? {}) as Record<string, unknown>;
      const total = Number(payment.amount ?? Number(o.fare ?? 0) + Number(o.shoppingTotal ?? 0));
      const method = String(payment.method ?? 'CASH');

      const msgText = [
        `🎉 *PESANAN SELESAI & LUNAS!*`,
        `Terima kasih telah menggunakan *GasTech Nunukan* (Kode: *${code}*) 🙏`,
        ``,
        `• Total Bayar: *${formatRupiah(total)}* (${method})`,
        `• Kurir: ${courierName}`,
        ``,
        `⭐ Bantu kami jadi lebih baik dengan memberi *Rating Bintang* untuk kurir di:`,
        `https://gastech.my.id/track?code=${code}`,
      ].join('\n');

      if (metaCfg.enabled) {
        const metaRes = await sendMetaCloudMessage({
          token: metaCfg.token,
          phoneNumberId: metaCfg.phoneNumberId,
          target: customerWa,
          message: msgText,
        });
        if (!metaRes.ok) {
          return res.status(502).json({ ok: false, error: 'Gagal kirim notif COMPLETED', data: metaRes.data });
        }
        return res.status(200).json({ ok: true, provider: 'meta-cloud-api', data: metaRes.data });
      }
      const fonnteRes = await sendFonnteMessage({ token: fonnteToken, target: customerWa, message: msgText });
      return res.status(fonnteRes.ok ? 200 : 502).json({ ok: fonnteRes.ok, data: fonnteRes.data });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal mengirim notif selesai',
      });
    }
  }

  // Mode khusus 3: Order dibatalkan Admin via web -> balas maaf kurir sedang off / belum tersedia
  if (body.action === 'order-cancelled' && body.orderId) {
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

      const code = String(o.code ?? '-');
      const msgText =
        `Maaf Kak 🙏 saat ini kurir *GasTech Nunukan* sedang off / belum tersedia sehingga pesanan *${code}* belum dapat diproses.\n\n` +
        `Pesanan kami batalkan agar Kakak tidak menunggu terlalu lama. Silakan coba pesan kembali beberapa saat lagi ya Kak! 🛵`;

      if (metaCfg.enabled) {
        const metaRes = await sendMetaCloudMessage({
          token: metaCfg.token,
          phoneNumberId: metaCfg.phoneNumberId,
          target: customerWa,
          message: msgText,
        });
        if (!metaRes.ok) {
          return res.status(502).json({ ok: false, error: 'Gagal kirim notif CANCELLED', data: metaRes.data });
        }
        return res.status(200).json({ ok: true, provider: 'meta-cloud-api', data: metaRes.data });
      }
      const fonnteRes = await sendFonnteMessage({ token: fonnteToken, target: customerWa, message: msgText });
      return res.status(fonnteRes.ok ? 200 : 502).json({ ok: fonnteRes.ok, data: fonnteRes.data });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal mengirim notif batal',
      });
    }
  }

  // Mode khusus 4: Kurir menekan "Sampai di Tujuan" -> kirim rincian nota + barcode QRIS kurir otomatis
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
        );
      }

      const receiptText = lines.join('\n');

      // Prioritas: Meta Cloud API (bisa kirim gambar barcode QRIS langsung tanpa watermark)
      if (metaCfg.enabled) {
        const metaRes = await sendMetaCloudMessage({
          token: metaCfg.token,
          phoneNumberId: metaCfg.phoneNumberId,
          target: customerWa,
          message: receiptText,
          imageUrl: isPaid ? undefined : qrisPublicUrl,
        });
        if (!metaRes.ok) {
          const errObj = (metaRes.data.error ?? {}) as Record<string, unknown>;
          return res.status(502).json({
            ok: false,
            error: String(errObj.message ?? 'Meta Cloud API gagal mengirim nota'),
            data: metaRes.data,
          });
        }
        return res.status(200).json({
          ok: true,
          provider: 'meta-cloud-api',
          sentWithImage: metaRes.sentWithImage,
          qrisUrl: qrisPublicUrl,
          data: metaRes.data,
        });
      }

      // Fallback: Fonnte (coba kirim dengan gambar, lalu fallback teks jika paket Free)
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
    if (metaCfg.enabled) {
      const metaRes = await sendMetaCloudMessage({
        token: metaCfg.token,
        phoneNumberId: metaCfg.phoneNumberId,
        target,
        message,
        imageUrl: body.imageUrl,
      });
      if (!metaRes.ok) {
        const errObj = (metaRes.data.error ?? {}) as Record<string, unknown>;
        return res.status(502).json({
          ok: false,
          error: String(errObj.message ?? 'Meta Cloud API gagal mengirim pesan'),
          data: metaRes.data,
        });
      }
      return res.status(200).json({ ok: true, provider: 'meta-cloud-api', data: metaRes.data });
    }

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
