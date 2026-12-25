# GasTech Kurir (APK Android — Flutter + Firebase + Auto-Update GitHub)

Aplikasi Android khusus kurir/driver **GasTech** (`gastech.my.id`).

## Cara Build APK Otomatis & Auto-Update (Tanpa Install Flutter di Laptop)

1. Push proyek ini ke repository **GitHub** (buat **Public** agar kurir bisa langsung unduh APK update tanpa login GitHub — keamanan data tetap dilindungi penuh oleh `firestore.rules`).
2. Setiap kali ingin rilis APK baru:
   - **Cara 1 (via Tag Git):**
     ```powershell
     git tag v1.0.0
     git push origin v1.0.0
     ```
   - **Cara 2 (via Web GitHub):** buka tab **Actions** → pilih **Build & Release GasTech Kurir APK** → klik **Run workflow** → isi nomor versi (contoh `1.0.0` atau `1.0.1`) → klik **Run workflow**.
3. Dalam ±3–5 menit, file **`gastech-kurir-v1.0.0.apk`** otomatis muncul di tab **Releases** GitHub untuk dibagikan langsung ke kurir.
4. **Auto-Update di HP Kurir:** setiap kali Anda merilis versi lebih tinggi (misal `v1.0.1`), APK di HP kurir otomatis mendeteksi rilis terbaru dari GitHub Releases saat dibuka (atau lewat ikon update di pojok kanan atas) dan menampilkan tombol **Unduh Update**.
