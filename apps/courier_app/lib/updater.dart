import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';
import 'package:path_provider/path_provider.dart';
import 'package:url_launcher/url_launcher.dart';
import 'theme.dart';

/// Diisi otomatis oleh GitHub Actions saat build:
/// --dart-define=GITHUB_REPO=username/nama-repo
const String kGithubRepo = String.fromEnvironment('GITHUB_REPO', defaultValue: '');

const _lifecycleChannel = MethodChannel('id.my.gastech/app_lifecycle');

class ReleaseInfo {
  const ReleaseInfo({
    required this.version,
    required this.apkUrl,
    required this.notes,
  });

  final String version;
  final String apkUrl;
  final String notes;
}

class AppUpdater {
  /// Cek versi terbaru dari GitHub Releases. Mengembalikan ReleaseInfo jika ada update.
  static Future<ReleaseInfo?> checkLatest() async {
    if (kGithubRepo.isEmpty) return null;

    final info = await PackageInfo.fromPlatform();
    final current = _parseVersion(info.version);

    final uri = Uri.parse('https://api.github.com/repos/$kGithubRepo/releases/latest');
    final res = await http.get(uri, headers: {'Accept': 'application/vnd.github+json'});
    if (res.statusCode != 200) return null;

    final json = jsonDecode(res.body) as Map<String, dynamic>;
    final tag = (json['tag_name'] ?? '').toString().replaceFirst(RegExp(r'^[vV]'), '');
    final latest = _parseVersion(tag);
    if (!_isNewer(latest, current)) return null;

    final assets = (json['assets'] as List?) ?? [];
    String? apkUrl;
    for (final a in assets) {
      final name = (a['name'] ?? '').toString().toLowerCase();
      if (name.endsWith('.apk')) {
        apkUrl = a['browser_download_url']?.toString();
        break;
      }
    }
    if (apkUrl == null || apkUrl.isEmpty) return null;

    return ReleaseInfo(
      version: tag,
      apkUrl: apkUrl,
      notes: (json['body'] ?? 'Perbaikan dan peningkatan performa GasTech Kurir.').toString(),
    );
  }

  /// Tampilkan dialog update in-app jika ada versi baru.
  static Future<void> checkAndPrompt(BuildContext context, {bool silentIfLatest = true}) async {
    try {
      final release = await checkLatest();
      if (!context.mounted) return;
      if (release == null) {
        if (!silentIfLatest) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Aplikasi sudah menggunakan versi terbaru.')),
          );
        }
        return;
      }

      await showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (ctx) => _InAppUpdateDialog(release: release),
      );
    } catch (_) {
      if (!silentIfLatest && context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Gagal mengecek update. Periksa koneksi internet.')),
        );
      }
    }
  }

  static List<int> _parseVersion(String v) {
    final clean = v.split('+').first.split('-').first;
    return clean.split('.').map((p) => int.tryParse(p) ?? 0).toList();
  }

  static bool _isNewer(List<int> latest, List<int> current) {
    final len = latest.length > current.length ? latest.length : current.length;
    for (var i = 0; i < len; i++) {
      final l = i < latest.length ? latest[i] : 0;
      final c = i < current.length ? current[i] : 0;
      if (l > c) return true;
      if (l < c) return false;
    }
    return false;
  }
}

class _InAppUpdateDialog extends StatefulWidget {
  const _InAppUpdateDialog({required this.release});
  final ReleaseInfo release;

  @override
  State<_InAppUpdateDialog> createState() => _InAppUpdateDialogState();
}

class _InAppUpdateDialogState extends State<_InAppUpdateDialog> {
  bool _downloading = false;
  double? _progress;
  String _statusText = '';
  String? _downloadedPath;
  String? _error;

  Future<void> _downloadAndInstall() async {
    if (_downloadedPath != null && await File(_downloadedPath!).exists()) {
      await _triggerInstall(_downloadedPath!);
      return;
    }

    setState(() {
      _downloading = true;
      _progress = 0;
      _error = null;
      _statusText = 'Menghubungkan ke server rilis...';
    });

    final client = http.Client();
    IOSink? sink;
    try {
      final req = http.Request('GET', Uri.parse(widget.release.apkUrl));
      final res = await client.send(req);
      if (res.statusCode != 200) {
        throw Exception('Server mengembalikan status ${res.statusCode}');
      }

      final totalBytes = res.contentLength ?? 0;
      final dir = await getTemporaryDirectory();
      final outFile = File('${dir.path}/gastech_kurir_v${widget.release.version}.apk');
      if (await outFile.exists()) await outFile.delete();
      sink = outFile.openWrite();

      var received = 0;
      await for (final chunk in res.stream) {
        sink.add(chunk);
        received += chunk.length;
        if (!mounted) return;
        final mbDone = (received / (1024 * 1024)).toStringAsFixed(1);
        if (totalBytes > 0) {
          final mbTotal = (totalBytes / (1024 * 1024)).toStringAsFixed(1);
          final pct = (received / totalBytes).clamp(0.0, 1.0);
          setState(() {
            _progress = pct;
            _statusText = 'Mengunduh ${(pct * 100).round()}% ($mbDone / $mbTotal MB)';
          });
        } else {
          setState(() {
            _progress = null;
            _statusText = 'Mengunduh $mbDone MB...';
          });
        }
      }

      await sink.flush();
      await sink.close();
      sink = null;

      if (!mounted) return;
      setState(() {
        _downloading = false;
        _downloadedPath = outFile.path;
        _progress = 1.0;
        _statusText = 'Unduhan selesai! Membuka installer...';
      });

      await _triggerInstall(outFile.path);
    } catch (e) {
      await sink?.close();
      if (!mounted) return;
      setState(() {
        _downloading = false;
        _error = 'Gagal mengunduh update: $e';
      });
    } finally {
      client.close();
    }
  }

  Future<void> _triggerInstall(String path) async {
    try {
      final result = await _lifecycleChannel.invokeMethod<String>('installApk', {'path': path});
      if (!mounted) return;
      if (result == 'NEED_PERMISSION') {
        setState(() {
          _statusText =
              'Aktifkan izin "Izinkan dari sumber ini" untuk GasTech Kurir, lalu kembali & tekan Pasang Update.';
        });
      } else {
        setState(() {
          _statusText = 'Silakan ketuk Install / Update pada layar Android.';
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'Gagal membuka installer: $e';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final hasFile = _downloadedPath != null;

    return Dialog(
      backgroundColor: isDark ? GasTechColors.darkCard : GasTechColors.white,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      insetPadding: const EdgeInsets.symmetric(horizontal: 24),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(22, 24, 22, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(
                    color: GasTechColors.red.withValues(alpha: 0.14),
                    shape: BoxShape.circle,
                  ),
                  child: const Icon(Icons.system_update, color: GasTechColors.red),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Update Tersedia (v${widget.release.version})',
                        style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                      ),
                      const Text(
                        'Unduh & pasang langsung di dalam aplikasi',
                        style: TextStyle(fontSize: 11, color: Colors.grey),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 120),
              child: SingleChildScrollView(
                child: Text(
                  widget.release.notes,
                  style: TextStyle(
                    fontSize: 12.5,
                    height: 1.4,
                    color: isDark ? Colors.white70 : Colors.grey.shade700,
                  ),
                ),
              ),
            ),
            if (_downloading || _statusText.isNotEmpty) ...[
              const SizedBox(height: 16),
              ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: LinearProgressIndicator(
                  value: _progress,
                  minHeight: 8,
                  color: GasTechColors.red,
                  backgroundColor: GasTechColors.red.withValues(alpha: 0.16),
                ),
              ),
              const SizedBox(height: 8),
              Text(
                _statusText,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: isDark ? Colors.white70 : Colors.grey.shade800,
                ),
              ),
            ],
            if (_error != null) ...[
              const SizedBox(height: 10),
              Text(_error!, style: const TextStyle(fontSize: 12, color: GasTechColors.red)),
              TextButton(
                onPressed: () => launchUrl(
                  Uri.parse(widget.release.apkUrl),
                  mode: LaunchMode.externalApplication,
                ),
                child: const Text('Unduh manual lewat browser'),
              ),
            ],
            const SizedBox(height: 18),
            SizedBox(
              height: 46,
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: GasTechColors.red,
                  foregroundColor: Colors.white,
                  elevation: 0,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
                onPressed: _downloading ? null : _downloadAndInstall,
                icon: Icon(hasFile ? Icons.install_mobile : Icons.download_rounded, size: 18),
                label: Text(
                  _downloading
                      ? 'Mengunduh...'
                      : (hasFile ? 'Pasang Update Sekarang' : 'Update Sekarang'),
                ),
              ),
            ),
            if (!_downloading) ...[
              const SizedBox(height: 8),
              SizedBox(
                height: 44,
                child: OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: isDark ? Colors.white70 : Colors.grey.shade800,
                    side: BorderSide(color: isDark ? Colors.white24 : Colors.grey.shade300),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  onPressed: () => Navigator.of(context).pop(),
                  child: const Text('Nanti'),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
