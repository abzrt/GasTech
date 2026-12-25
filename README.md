# GasTech — Kabupaten Nunukan (`gastech.my.id`)

Layanan antar on-demand (Ojek Motor, Antar Mobil, Kirim Barang, Titip Beli) berbasis **Firebase** (Cloud Firestore, Firebase Auth, Firebase Storage, Firebase Hosting).

## 1. Setup Firebase Console (Sekali di Awal)
1. Buka [Firebase Console](https://console.firebase.google.com) dan buat project baru (contoh: `gastech-nunukan`).
2. Aktifkan:
   - **Authentication** → Sign-in method → aktifkan **Email/Password**.
   - **Cloud Firestore** → Create database → pilih lokasi `asia-southeast2` (Jakarta) atau `asia-southeast1` (Singapura).
   - **Storage** → Get started.
3. Tambahkan akun **Owner** pertama:
   - Di **Authentication → Users → Add user**, buat akun misal `owner@gastech.my.id` + password. Salin **User UID**-nya.
   - Di **Firestore Database**, buat koleksi `admins` dengan Document ID = **User UID** tadi, isi field:
     - `name` (string): `Owner GasTech`
     - `email` (string): `owner@gastech.my.id`
     - `role` (string): `OWNER`
     - `active` (boolean): `true`
4. Di **Project Settings → Your apps → Add app (Web)**, salin konfigurasi ke `apps/admin-web/.env.local` (lihat contoh di `apps/admin-web/.env.example`).
5. Ubah nama project di `.firebaserc` sesuai Project ID Anda.

## 2. Jalankan Admin Web di Lokal
```powershell
npm run web:dev
```
Buka `http://localhost:3000`, login sebagai owner, lalu klik **"Isi Data Awal (Nunukan & Sebatik)"** di Dashboard.

## 3. Deploy ke Firebase Hosting & Hubungkan Domain `gastech.my.id`
```powershell
npx firebase-tools login
npm run deploy
```
Lalu di **Firebase Console → Hosting → Add custom domain**:
1. Masukkan `gastech.my.id`.
2. Tambahkan **TXT record** (verifikasi kepemilikan) dan **A record** yang diberikan Firebase di panel DNS **IDCloudHost**.
3. Tunggu propagasi DNS (beberapa menit s/d jam), sertifikat SSL HTTPS akan aktif otomatis.

## 4. APK Kurir Android
Lihat panduan di `apps/courier_app/README.md`.
