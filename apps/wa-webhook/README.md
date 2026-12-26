# GasTech WA Gateway (Fonnte + AutoResponder)

Backend serverless gratis di **Vercel** yang menghubungkan WhatsApp ke Firestore GasTech untuk:
1. **Inbound (`POST /api/wa-webhook`):** Menerima pesan pelanggan dari **Fonnte** (atau AutoResponder WA), membuat order `SEARCHING` otomatis ke APK kurir, membalas otomatis + link tracking, serta melayani perintah `CEK GT-xxxx`.
2. **Outbound (`GET & POST /api/wa-send`):** Mengecek status perangkat Fonnte dan mengirim pesan / broadcast promo otomatis dari Panel Admin Web (terproteksi Firebase ID Token milik admin/kurir aktif).

## Cara Setup Fonnte (3 Langkah)

1. **Daftar gratis di https://fonnte.com** → tambahkan Device WhatsApp → scan QR pakai nomor WA khusus GasTech → salin **API Token**.
2. **Deploy folder `apps/wa-webhook` ke Vercel** dan isi Environment Variables berikut di Vercel Project Settings:
   - `FIREBASE_SERVICE_ACCOUNT_JSON` — isi JSON service account Firebase `gastech-c1af5`
   - `FONNTE_TOKEN` — API Token dari dashboard Fonnte
   - `WEBHOOK_SECRET` *(opsional)* — string rahasia untuk query `?secret=...`
3. **Pasang Webhook & URL Gateway:**
   - Di **Dashboard Fonnte → Device → Webhook URL**, isi:
     `https://<domain-vercel-anda>.vercel.app/api/wa-webhook`
   - Di **Panel Admin GasTech → Pengaturan → URL WA Gateway (Vercel)**, isi:
     `https://<domain-vercel-anda>.vercel.app`
   - Klik **Cek Koneksi Fonnte** dan **Tes Kirim WA** untuk memastikan langsung terhubung!
