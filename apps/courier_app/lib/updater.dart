import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';
import 'package:url_launcher/url_launcher.dart';
import 'theme.dart';

/// Diisi otomatis oleh GitHub Actions saat build:
/// --dart-define=GITHUB_REPO=username/nama-repo
const String kGithubRepo = String.fromEnvironment('GITHUB_REPO', defaultValue: '');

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

  /// Tampilkan dialog update jika ada versi baru.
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
        builder: (ctx) => AlertDialog(
          title: Text('Update Tersedia (v${release.version})'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Versi terbaru GasTech Kurir tersedia di GitHub Releases. Unduh lalu instal APK-nya:',
                  style: TextStyle(fontSize: 13),
                ),
                const SizedBox(height: 10),
                Text(release.notes, style: const TextStyle(fontSize: 12, color: Colors.black54)),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: const Text('Nanti'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: GasTechColors.red,
                foregroundColor: Colors.white,
                minimumSize: const Size(120, 42),
              ),
              onPressed: () async {
                Navigator.of(ctx).pop();
                await launchUrl(
                  Uri.parse(release.apkUrl),
                  mode: LaunchMode.externalApplication,
                );
              },
              child: const Text('Unduh Update'),
            ),
          ],
        ),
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
