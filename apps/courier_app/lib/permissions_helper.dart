import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:permission_handler/permission_handler.dart';
import 'theme.dart';

const _lifecycleChannel = MethodChannel('id.my.gastech/app_lifecycle');

/// Meminimalkan aplikasi ke latar belakang Android tanpa mematikan prosesnya.
Future<void> moveAppToBackground() async {
  try {
    await _lifecycleChannel.invokeMethod<bool>('moveToBackground');
  } catch (_) {
    // Fallback jika channel belum tersedia
  }
}

/// Meminta semua izin penting secara otomatis agar aplikasi kurir berjalan lancar.
Future<void> requestAllEssentialPermissions() async {
  try {
    // 1. Izin dasar yang bisa diminta bersamaan
    await [
      Permission.locationWhenInUse,
      Permission.notification,
      Permission.camera,
      Permission.photos,
    ].request();

    // 2. Izin lokasi latar belakang (Android mewajibkan diminta setelah locationWhenInUse disetujui)
    if (await Permission.locationWhenInUse.isGranted) {
      if (!await Permission.locationAlways.isGranted) {
        await Permission.locationAlways.request();
      }
    }

    // 3. Bebaskan dari optimasi baterai agar tidak dimatikan Android saat berjalan di background
    if (!await Permission.ignoreBatteryOptimizations.isGranted) {
      await Permission.ignoreBatteryOptimizations.request();
    }
  } catch (_) {}
}

/// Menampilkan sheet status semua perizinan APK agar kurir bisa cek / aktifkan ulang kapan saja.
Future<void> showPermissionsSheet(BuildContext context) async {
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
    ),
    builder: (ctx) => const _PermissionsSheetContent(),
  );
}

class _PermissionsSheetContent extends StatefulWidget {
  const _PermissionsSheetContent();

  @override
  State<_PermissionsSheetContent> createState() => _PermissionsSheetContentState();
}

class _PermissionsSheetContentState extends State<_PermissionsSheetContent> {
  Map<String, bool> _status = {};
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  Future<void> _refresh() async {
    final loc = await Permission.locationWhenInUse.isGranted;
    final locBg = await Permission.locationAlways.isGranted;
    final notif = await Permission.notification.isGranted;
    final cam = await Permission.camera.isGranted;
    final photos = await Permission.photos.isGranted || await Permission.storage.isGranted;
    final battery = await Permission.ignoreBatteryOptimizations.isGranted;
    if (!mounted) return;
    setState(() {
      _status = {
        'Lokasi GPS': loc,
        'Lokasi Latar Belakang': locBg,
        'Notifikasi': notif,
        'Kamera': cam,
        'Galeri Foto': photos,
        'Bebas Optimasi Baterai': battery,
      };
      _loading = false;
    });
  }

  Future<void> _requestAll() async {
    setState(() => _loading = true);
    await requestAllEssentialPermissions();
    await _refresh();
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'Perizinan Aplikasi GasTech',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 4),
            Text(
              'Aktifkan semua izin agar GPS, notifikasi orderan, kamera, dan mode latar belakang berjalan lancar.',
              style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
            ),
            const SizedBox(height: 12),
            if (_loading)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 24),
                child: Center(child: CircularProgressIndicator(color: GasTechColors.red)),
              )
            else
              ..._status.entries.map((e) => ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(
                      e.value ? Icons.check_circle : Icons.warning_amber_rounded,
                      color: e.value ? Colors.green.shade600 : Colors.orange.shade700,
                    ),
                    title: Text(e.key, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                    trailing: Text(
                      e.value ? 'Aktif' : 'Belum Aktif',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.bold,
                        color: e.value ? Colors.green.shade700 : GasTechColors.red,
                      ),
                    ),
                  )),
            const SizedBox(height: 12),
            ElevatedButton.icon(
              onPressed: _loading ? null : _requestAll,
              icon: const Icon(Icons.verified_user_outlined),
              label: const Text('Aktifkan Semua Izin'),
            ),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: () => openAppSettings(),
              icon: const Icon(Icons.settings_outlined),
              label: const Text('Buka Pengaturan Android'),
            ),
          ],
        ),
      ),
    );
  }
}
