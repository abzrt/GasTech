# GasTech AutoResponder WA Webhook

Endpoint gratis (deploy ke Vercel) yang menghubungkan aplikasi **AutoResponder for WA** di HP Android Admin ke **Cloud Firestore GasTech**.

## 1. Ambil Service Account Key dari Firebase
1. Buka [Firebase Console → Service Accounts](https://console.firebase.google.com/project/gastech-c1af5/settings/serviceaccounts/adminsdk).
2. Klik **Generate new private key** → unduh file `.json`.

## 2. Deploy Gratis ke Vercel
1. Login di [vercel.com](https://vercel.com) (pakai akun GitHub `abzrt`).
2. **Add New → Project** → pilih repo **`abzrt/GasTech`**.
3. Ubah **Root Directory** menjadi **`apps/wa-webhook`**.
4. Tambahkan **Environment Variables**:
   - `FIREBASE_SERVICE_ACCOUNT_JSON` → tempel seluruh isi file `.json` dari langkah 1.
   - `WEBHOOK_SECRET` → isi kode rahasia bebas (contoh: `gastech2026`).
5. Klik **Deploy** → Anda akan mendapat URL seperti:
   `https://gastech-wa-webhook.vercel.app/api/wa-webhook?secret=gastech2026`

## 3. Setting di Aplikasi AutoResponder for WA (HP Android Admin)
1. Instal **AutoResponder for WA** dari Google Play Store di HP yang memakai WhatsApp Admin GasTech.
2. Buat **Rule baru (+):**
   - **Received message:** pilih **`All`** (`*`)
   - **Connect own server:** aktifkan, lalu masukkan URL Webhook Vercel di atas (`https://.../api/wa-webhook?secret=gastech2026`).
   - **Receiver:** pilih **Individuals** (jangan grup).
3. Aktifkan AutoResponder — selesai! Setiap pelanggan yang chat ke WA Admin akan otomatis dibalas selamat datang, dan ordernya langsung masuk ke APK semua kurir yang sedang **ONLINE**.
