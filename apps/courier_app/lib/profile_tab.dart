import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:google_mlkit_barcode_scanning/google_mlkit_barcode_scanning.dart';
import 'package:image/image.dart' as img;
import 'package:image_picker/image_picker.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'permissions_helper.dart';
import 'theme.dart';
import 'updater.dart';

final Map<String, ImageProvider> _avatarProviderCache = {};

/// Mengubah `photoUrl` (data:image base64 atau http/https) menjadi ImageProvider ter-cache agar tidak berkedip.
ImageProvider? courierAvatarProvider(String photoUrl) {
  if (photoUrl.isEmpty) return null;
  final cached = _avatarProviderCache[photoUrl];
  if (cached != null) return cached;

  ImageProvider? provider;
  if (photoUrl.startsWith('data:image/')) {
    final comma = photoUrl.indexOf(',');
    if (comma != -1) {
      try {
        provider = MemoryImage(base64Decode(photoUrl.substring(comma + 1)));
      } catch (_) {
        return null;
      }
    }
  } else if (photoUrl.startsWith('http')) {
    provider = NetworkImage(photoUrl);
  }
  if (provider != null) {
    if (_avatarProviderCache.length > 8) _avatarProviderCache.clear();
    _avatarProviderCache[photoUrl] = provider;
  }
  return provider;
}

class ProfileTab extends StatefulWidget {
  const ProfileTab({
    super.key,
    required this.uid,
    required this.profile,
    required this.docRef,
    required this.onToggleTheme,
    required this.onLogout,
    required this.onOpenAdminChat,
    required this.onOpenNotifications,
    this.unreadChatCount = 0,
    this.unreadBroadcastCount = 0,
  });

  final String uid;
  final Map<String, dynamic> profile;
  final DocumentReference<Map<String, dynamic>> docRef;
  final Future<void> Function() onToggleTheme;
  final VoidCallback onLogout;
  final VoidCallback onOpenAdminChat;
  final VoidCallback onOpenNotifications;
  final int unreadChatCount;
  final int unreadBroadcastCount;

  @override
  State<ProfileTab> createState() => _ProfileTabState();
}

class _ProfileTabState extends State<ProfileTab> {
  late final Stream<QuerySnapshot<Map<String, dynamic>>> _areasStream;
  final _nameCtrl = TextEditingController();
  final _vehicleNameCtrl = TextEditingController();
  final _plateCtrl = TextEditingController();

  String _vehicleType = 'MOTOR';
  String? _areaId;
  String? _areaName;
  bool _saving = false;
  bool _uploadingPhoto = false;
  bool _uploadingQris = false;
  bool _initialized = false;

  @override
  void initState() {
    super.initState();
    _areasStream = FirebaseFirestore.instance
        .collection('serviceAreas')
        .where('active', isEqualTo: true)
        .snapshots();
    _syncFromProfile(widget.profile);
  }

  @override
  void didUpdateWidget(covariant ProfileTab oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!_initialized) {
      _syncFromProfile(widget.profile);
    }
  }

  void _syncFromProfile(Map<String, dynamic> p) {
    _nameCtrl.text = (p['name'] ?? '').toString();
    _vehicleType = (p['vehicleType'] ?? 'MOTOR').toString() == 'CAR' ? 'CAR' : 'MOTOR';
    _vehicleNameCtrl.text = (p['vehicleName'] ?? '').toString();
    _plateCtrl.text = (p['plate'] ?? '').toString();
    _areaId = p['areaId']?.toString();
    _areaName = p['areaName']?.toString();
    _initialized = true;
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _vehicleNameCtrl.dispose();
    _plateCtrl.dispose();
    super.dispose();
  }

  bool get _isActive => widget.profile['status'] == 'ACTIVE';

  Future<void> _pickAndUploadPhoto(ImageSource source) async {
    if (!_isActive) return;
    final messenger = ScaffoldMessenger.of(context);
    final picker = ImagePicker();
    final picked = await picker.pickImage(
      source: source,
      imageQuality: 65,
      maxWidth: 320,
      maxHeight: 320,
    );
    if (picked == null) return;

    setState(() => _uploadingPhoto = true);
    try {
      final bytes = await picked.readAsBytes();
      if (bytes.length > 250 * 1024) {
        messenger.showSnackBar(
          const SnackBar(content: Text('Ukuran foto terlalu besar, pilih foto lain.')),
        );
        return;
      }
      final dataUri = 'data:image/jpeg;base64,${base64Encode(bytes)}';
      await widget.docRef.update({
        'photoUrl': dataUri,
        'updatedAt': FieldValue.serverTimestamp(),
      });
      messenger.showSnackBar(
        const SnackBar(content: Text('Foto profil berhasil diperbarui.')),
      );
    } catch (e) {
      messenger.showSnackBar(
        SnackBar(content: Text('Gagal menyimpan foto: $e')),
      );
    } finally {
      if (mounted) setState(() => _uploadingPhoto = false);
    }
  }

  Future<void> _removePhoto() async {
    if (!_isActive) return;
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _uploadingPhoto = true);
    try {
      await widget.docRef.update({
        'photoUrl': null,
        'updatedAt': FieldValue.serverTimestamp(),
      });
      messenger.showSnackBar(
        const SnackBar(content: Text('Foto profil dihapus.')),
      );
    } catch (e) {
      messenger.showSnackBar(
        SnackBar(content: Text('Gagal menghapus foto: $e')),
      );
    } finally {
      if (mounted) setState(() => _uploadingPhoto = false);
    }
  }

  String _extractQrisMerchantName(String raw) {
    var i = 0;
    while (i + 4 <= raw.length) {
      final tag = raw.substring(i, i + 2);
      final len = int.tryParse(raw.substring(i + 2, i + 4));
      if (len == null || i + 4 + len > raw.length) break;
      final val = raw.substring(i + 4, i + 4 + len).trim();
      if (tag == '59' && val.isNotEmpty) return val;
      i += 4 + len;
    }
    return '';
  }

  Future<Uint8List> _composeLabeledQrCard(Uint8List qrPngBytes, String ownerLabel) async {
    final codec = await ui.instantiateImageCodec(qrPngBytes);
    final frame = await codec.getNextFrame();
    final qrImage = frame.image;

    const cardW = 600.0;
    const cardH = 690.0;
    const qrDrawSize = 480.0;
    const qrLeft = (cardW - qrDrawSize) / 2;
    const qrTop = 152.0;

    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder, const Rect.fromLTWH(0, 0, cardW, cardH));

    // Latar putih bersih (quiet zone maksimal untuk scan)
    canvas.drawRect(
      const Rect.fromLTWH(0, 0, cardW, cardH),
      Paint()..color = Colors.white,
    );

    // Strip merah tipis di bagian paling atas
    canvas.drawRect(
      const Rect.fromLTWH(0, 0, cardW, 10),
      Paint()..color = GasTechColors.red,
    );

    // Label Nama Barcode / Kurir
    final titlePainter = TextPainter(
      text: TextSpan(
        text: ownerLabel,
        style: const TextStyle(
          color: Color(0xFF111827),
          fontSize: 28,
          fontWeight: FontWeight.w800,
        ),
      ),
      textDirection: TextDirection.ltr,
      textAlign: TextAlign.center,
      maxLines: 1,
      ellipsis: '...',
    )..layout(maxWidth: cardW - 64);
    titlePainter.paint(
      canvas,
      Offset((cardW - titlePainter.width) / 2, 42),
    );

    // Subjudul kecil
    final subPainter = TextPainter(
      text: const TextSpan(
        text: 'QRIS PEMBAYARAN • GASTECH KURIR NUNUKAN',
        style: TextStyle(
          color: Color(0xFF6B7280),
          fontSize: 14,
          fontWeight: FontWeight.w700,
          letterSpacing: 0.8,
        ),
      ),
      textDirection: TextDirection.ltr,
      textAlign: TextAlign.center,
    )..layout(maxWidth: cardW - 48);
    subPainter.paint(
      canvas,
      Offset((cardW - subPainter.width) / 2, 86),
    );

    // Garis pemisah tipis
    canvas.drawLine(
      const Offset(60, 124),
      const Offset(cardW - 60, 124),
      Paint()
        ..color = const Color(0xFFE5E7EB)
        ..strokeWidth = 1.5,
    );

    // Gambar kotak barcode QR yang sudah ter-crop presisi
    canvas.drawImageRect(
      qrImage,
      Rect.fromLTWH(0, 0, qrImage.width.toDouble(), qrImage.height.toDouble()),
      const Rect.fromLTWH(qrLeft, qrTop, qrDrawSize, qrDrawSize),
      Paint()..filterQuality = FilterQuality.high,
    );

    final picture = recorder.endRecording();
    final rendered = await picture.toImage(cardW.toInt(), cardH.toInt());
    final byteData = await rendered.toByteData(format: ui.ImageByteFormat.png);
    qrImage.dispose();
    rendered.dispose();
    if (byteData == null) return qrPngBytes;

    final decodedCard = img.decodePng(byteData.buffer.asUint8List());
    if (decodedCard == null) return byteData.buffer.asUint8List();
    return Uint8List.fromList(img.encodeJpg(decodedCard, quality: 86));
  }

  Future<void> _pickAndUploadQris(ImageSource source) async {
    if (!_isActive) return;
    final messenger = ScaffoldMessenger.of(context);
    final picker = ImagePicker();
    final picked = await picker.pickImage(
      source: source,
      imageQuality: 92,
      maxWidth: 1600,
      maxHeight: 1600,
    );
    if (picked == null) return;

    setState(() => _uploadingQris = true);
    final scanner = BarcodeScanner(formats: [BarcodeFormat.qrCode]);
    try {
      final rawBytes = await picked.readAsBytes();
      final decoded = img.decodeImage(rawBytes);
      if (decoded == null) {
        messenger.showSnackBar(
          const SnackBar(content: Text('Gagal membaca file gambar QRIS.')),
        );
        return;
      }

      final upright = img.bakeOrientation(decoded);
      Rect? qrBox;
      var autoCropped = false;
      var qrisOwnerName = (widget.profile['name'] ?? 'Kurir GasTech').toString().trim();

      try {
        final inputImage = InputImage.fromFilePath(picked.path);
        final barcodes = await scanner.processImage(inputImage);
        if (barcodes.isNotEmpty) {
          Barcode? qrisBarcode;
          for (final b in barcodes) {
            final raw = (b.rawValue ?? '').trim();
            if (raw.startsWith('000201') || raw.toUpperCase().contains('QRIS')) {
              qrisBarcode = b;
              break;
            }
          }
          if (qrisBarcode == null) {
            messenger.showSnackBar(
              const SnackBar(
                content: Text(
                  'Gambar ini bukan kode QRIS pembayaran. Silakan pilih screenshot/foto QRIS yang valid.',
                ),
              ),
            );
            return;
          }
          qrBox = qrisBarcode.boundingBox;
          final merchant = _extractQrisMerchantName((qrisBarcode.rawValue ?? '').trim());
          if (merchant.isNotEmpty) {
            qrisOwnerName = merchant;
          }
        }
      } catch (_) {
        // Fallback jika modul ML Kit belum tersedia di perangkat -> simpan gambar terkompresi
        qrBox = null;
      }

      Uint8List finalBytes;
      if (qrBox != null && qrBox.width >= 16 && qrBox.height >= 16) {
        final side = math.max(qrBox.width, qrBox.height);
        final cx = qrBox.left + qrBox.width / 2;
        final cy = qrBox.top + qrBox.height / 2;
        final half = side / 2;

        final left = (cx - half).floor().clamp(0, upright.width - 1);
        final top = (cy - half).floor().clamp(0, upright.height - 1);
        final right = (cx + half).ceil().clamp(left + 1, upright.width);
        final bottom = (cy + half).ceil().clamp(top + 1, upright.height);

        final cropped = img.copyCrop(
          upright,
          x: left,
          y: top,
          width: right - left,
          height: bottom - top,
        );

        final resizedQr = img.copyResize(
          cropped,
          width: 480,
          height: 480,
          interpolation: img.Interpolation.linear,
        );
        final qrPng = Uint8List.fromList(img.encodePng(resizedQr));
        finalBytes = await _composeLabeledQrCard(qrPng, qrisOwnerName);
        autoCropped = true;
      } else {
        final resized = upright.width > 600
            ? img.copyResize(upright, width: 600, interpolation: img.Interpolation.linear)
            : upright;
        finalBytes = Uint8List.fromList(img.encodeJpg(resized, quality: 78));
      }

      if (finalBytes.length > 250 * 1024) {
        final smaller = img.copyResize(upright, width: 480, interpolation: img.Interpolation.linear);
        finalBytes = Uint8List.fromList(img.encodeJpg(smaller, quality: 70));
      }

      final dataUri = 'data:image/jpeg;base64,${base64Encode(finalBytes)}';
      await widget.docRef.update({
        'qrisImageUrl': dataUri,
        'updatedAt': FieldValue.serverTimestamp(),
      });
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            autoCropped
                ? 'QRIS otomatis ter-crop rapi & berhasil disimpan!'
                : 'QRIS pribadi berhasil disimpan!',
          ),
        ),
      );
    } catch (e) {
      messenger.showSnackBar(
        SnackBar(content: Text('Gagal menyimpan QRIS: $e')),
      );
    } finally {
      try {
        await scanner.close();
      } catch (_) {}
      if (mounted) setState(() => _uploadingQris = false);
    }
  }

  Future<void> _removeQris() async {
    if (!_isActive) return;
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _uploadingQris = true);
    try {
      await widget.docRef.update({
        'qrisImageUrl': null,
        'updatedAt': FieldValue.serverTimestamp(),
      });
      messenger.showSnackBar(const SnackBar(content: Text('QRIS pribadi dihapus.')));
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text('Gagal menghapus QRIS: $e')));
    } finally {
      if (mounted) setState(() => _uploadingQris = false);
    }
  }

  void _showQrisOptions(bool hasQris) {
    if (!_isActive || _uploadingQris) return;
    showModalBottomSheet<void>(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text(
                'QRIS Pribadi Kurir',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 8),
              ListTile(
                leading: const Icon(Icons.photo_library, color: GasTechColors.red),
                title: const Text('Pilih Gambar QRIS dari Galeri'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndUploadQris(ImageSource.gallery);
                },
              ),
              ListTile(
                leading: const Icon(Icons.camera_alt, color: GasTechColors.red),
                title: const Text('Foto QRIS dengan Kamera'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndUploadQris(ImageSource.camera);
                },
              ),
              if (hasQris)
                ListTile(
                  leading: const Icon(Icons.delete_outline, color: Colors.grey),
                  title: const Text('Hapus QRIS Pribadi'),
                  onTap: () {
                    Navigator.pop(ctx);
                    _removeQris();
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }

  void _showPhotoOptions(bool hasPhoto) {
    if (!_isActive || _uploadingPhoto) return;
    showModalBottomSheet<void>(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text(
                'Ubah Foto Profil',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 8),
              ListTile(
                leading: const Icon(Icons.camera_alt, color: GasTechColors.red),
                title: const Text('Ambil Foto dari Kamera'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndUploadPhoto(ImageSource.camera);
                },
              ),
              ListTile(
                leading: const Icon(Icons.photo_library, color: GasTechColors.red),
                title: const Text('Pilih dari Galeri'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndUploadPhoto(ImageSource.gallery);
                },
              ),
              if (hasPhoto)
                ListTile(
                  leading: const Icon(Icons.delete_outline, color: Colors.grey),
                  title: const Text('Hapus Foto Profil'),
                  onTap: () {
                    Navigator.pop(ctx);
                    _removePhoto();
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _saveProfile() async {
    if (!_isActive) return;
    final messenger = ScaffoldMessenger.of(context);
    final name = _nameCtrl.text.trim();
    final vehicleName = _vehicleNameCtrl.text.trim();
    final plate = _plateCtrl.text.trim().toUpperCase();

    if (name.isEmpty) {
      messenger.showSnackBar(const SnackBar(content: Text('Nama lengkap tidak boleh kosong.')));
      return;
    }
    if (vehicleName.isEmpty) {
      messenger.showSnackBar(const SnackBar(content: Text('Merk / tipe kendaraan wajib diisi.')));
      return;
    }
    if (plate.isEmpty) {
      messenger.showSnackBar(const SnackBar(content: Text('Nomor plat kendaraan wajib diisi.')));
      return;
    }

    setState(() => _saving = true);
    try {
      final updates = <String, dynamic>{
        'name': name,
        'vehicleType': _vehicleType,
        'vehicleName': vehicleName,
        'plate': plate,
        'updatedAt': FieldValue.serverTimestamp(),
      };
      if (_areaId != null && _areaId!.isNotEmpty) {
        updates['areaId'] = _areaId;
        updates['areaName'] = _areaName;
      }
      await widget.docRef.update(updates);
      _plateCtrl.text = plate;
      messenger.showSnackBar(
        const SnackBar(content: Text('Profil kurir berhasil disimpan.')),
      );
    } catch (e) {
      messenger.showSnackBar(
        SnackBar(content: Text('Gagal menyimpan profil: $e')),
      );
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _showChangePasswordDialog() async {
    final oldCtrl = TextEditingController();
    final newCtrl = TextEditingController();
    final confirmCtrl = TextEditingController();
    final messenger = ScaffoldMessenger.of(context);
    String? dialogErr;
    var busy = false;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: const Text('Ganti Password'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Password Lama', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
              const SizedBox(height: 5),
              TextField(
                controller: oldCtrl,
                obscureText: true,
                decoration: const InputDecoration(
                  hintText: 'Masukkan password lama',
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
              ),
              const SizedBox(height: 10),
              const Text('Password Baru (min. 6 karakter)',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
              const SizedBox(height: 5),
              TextField(
                controller: newCtrl,
                obscureText: true,
                decoration: const InputDecoration(
                  hintText: 'Masukkan password baru',
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
              ),
              const SizedBox(height: 10),
              const Text('Ulangi Password Baru',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
              const SizedBox(height: 5),
              TextField(
                controller: confirmCtrl,
                obscureText: true,
                decoration: const InputDecoration(
                  hintText: 'Ketik ulang password baru',
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
              ),
              if (dialogErr != null) ...[
                const SizedBox(height: 8),
                Text(dialogErr!, style: const TextStyle(color: GasTechColors.red, fontSize: 12)),
              ],
            ],
          ),
          actions: [
            TextButton(
              onPressed: busy ? null : () => Navigator.pop(ctx),
              child: const Text('Batal'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(minimumSize: const Size(110, 40)),
              onPressed: busy
                  ? null
                  : () async {
                      final oldPass = oldCtrl.text;
                      final newPass = newCtrl.text;
                      final confirmPass = confirmCtrl.text;
                      if (oldPass.isEmpty || newPass.length < 6) {
                        setDialogState(
                          () => dialogErr = 'Password baru minimal 6 karakter.',
                        );
                        return;
                      }
                      if (newPass != confirmPass) {
                        setDialogState(() => dialogErr = 'Konfirmasi password tidak cocok.');
                        return;
                      }
                      setDialogState(() {
                        busy = true;
                        dialogErr = null;
                      });
                      try {
                        final user = FirebaseAuth.instance.currentUser;
                        if (user == null || user.email == null) {
                          throw Exception('Sesi login tidak valid.');
                        }
                        final cred = EmailAuthProvider.credential(
                          email: user.email!,
                          password: oldPass,
                        );
                        await user.reauthenticateWithCredential(cred);
                        await user.updatePassword(newPass);
                        if (ctx.mounted) Navigator.pop(ctx);
                        messenger.showSnackBar(
                          const SnackBar(content: Text('Password berhasil diperbarui.')),
                        );
                      } on FirebaseAuthException catch (e) {
                        setDialogState(() {
                          busy = false;
                          dialogErr = e.code == 'wrong-password' || e.code == 'invalid-credential'
                              ? 'Password lama salah.'
                              : (e.message ?? 'Gagal mengganti password.');
                        });
                      } catch (e) {
                        setDialogState(() {
                          busy = false;
                          dialogErr = e.toString();
                        });
                      }
                    },
              child: Text(busy ? 'Menyimpan...' : 'Simpan'),
            ),
          ],
        ),
      ),
    );
    oldCtrl.dispose();
    newCtrl.dispose();
    confirmCtrl.dispose();
  }

  Future<void> _confirmLogout() async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Keluar Akun?'),
        content: const Text('Anda akan keluar dari akun kurir GasTech di perangkat ini.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Batal')),
          ElevatedButton(
            style: ElevatedButton.styleFrom(minimumSize: const Size(90, 40)),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Keluar'),
          ),
        ],
      ),
    );
    if (yes == true) widget.onLogout();
  }

  @override
  Widget build(BuildContext context) {
    final photoUrl = (widget.profile['photoUrl'] ?? '').toString();
    final avatarImage = courierAvatarProvider(photoUrl);
    final hasPhoto = avatarImage != null;
    final qrisUrl = (widget.profile['qrisImageUrl'] ?? '').toString();
    final qrisImage = courierAvatarProvider(qrisUrl);
    final hasQris = qrisImage != null;
    final phone = (widget.profile['phone'] ?? '-').toString();
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // Kartu Foto Profil & Identitas Akun
        Card(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              children: [
                Stack(
                  alignment: Alignment.bottomRight,
                  children: [
                    GestureDetector(
                      onTap: () => _showPhotoOptions(hasPhoto),
                      child: CircleAvatar(
                        radius: 48,
                        backgroundColor: GasTechColors.red.withValues(alpha: 0.14),
                        backgroundImage: avatarImage,
                        child: _uploadingPhoto
                            ? const CircularProgressIndicator(color: GasTechColors.red)
                            : (!hasPhoto
                                ? const Icon(Icons.person, size: 48, color: GasTechColors.red)
                                : null),
                      ),
                    ),
                    Material(
                      color: GasTechColors.red,
                      shape: const CircleBorder(),
                      elevation: 2,
                      child: InkWell(
                        customBorder: const CircleBorder(),
                        onTap: () => _showPhotoOptions(hasPhoto),
                        child: const Padding(
                          padding: EdgeInsets.all(8),
                          child: Icon(Icons.camera_alt, color: Colors.white, size: 18),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Text(
                  (widget.profile['name'] ?? 'Kurir GasTech').toString(),
                  style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 4),
                Text(
                  phone,
                  style: TextStyle(fontSize: 13, color: Colors.grey.shade600),
                ),
                const SizedBox(height: 10),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                      decoration: BoxDecoration(
                        color: _isActive ? Colors.green.shade100 : Colors.red.shade100,
                        borderRadius: BorderRadius.circular(20),
                      ),
                      child: Text(
                        _isActive ? 'AKUN AKTIF' : 'AKUN NONAKTIF',
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.bold,
                          color: _isActive ? Colors.green.shade800 : Colors.red.shade800,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    TextButton.icon(
                      onPressed: _uploadingPhoto ? null : () => _showPhotoOptions(hasPhoto),
                      icon: const Icon(Icons.edit, size: 15),
                      label: Text(_uploadingPhoto ? 'Mengunggah...' : 'Ganti Foto'),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),

        const SizedBox(height: 12),

        // Form Edit Profil & Kendaraan
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Edit Profil & Kendaraan',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 4),
                Text(
                  'Perubahan langsung tersinkron ke sistem admin & tampilan pelanggan.',
                  style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                ),
                const SizedBox(height: 14),
                const Text(
                  'Nama Lengkap',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: _nameCtrl,
                  enabled: _isActive,
                  textCapitalization: TextCapitalization.words,
                  decoration: const InputDecoration(
                    hintText: 'Masukkan nama lengkap',
                    prefixIcon: Icon(Icons.badge_outlined),
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 14),
                const Text(
                  'Jenis Kendaraan',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 6),
                Row(
                  children: [
                    Expanded(
                      child: ChoiceChip(
                        avatar: Icon(
                          Icons.two_wheeler,
                          size: 18,
                          color: _vehicleType == 'MOTOR' ? Colors.white : GasTechColors.red,
                        ),
                        label: const Center(child: Text('Motor')),
                        selected: _vehicleType == 'MOTOR',
                        selectedColor: GasTechColors.red,
                        labelStyle: TextStyle(
                          color: _vehicleType == 'MOTOR' ? Colors.white : null,
                          fontWeight: FontWeight.bold,
                        ),
                        onSelected: _isActive
                            ? (_) => setState(() => _vehicleType = 'MOTOR')
                            : null,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: ChoiceChip(
                        avatar: Icon(
                          Icons.directions_car,
                          size: 18,
                          color: _vehicleType == 'CAR' ? Colors.white : GasTechColors.red,
                        ),
                        label: const Center(child: Text('Mobil')),
                        selected: _vehicleType == 'CAR',
                        selectedColor: GasTechColors.red,
                        labelStyle: TextStyle(
                          color: _vehicleType == 'CAR' ? Colors.white : null,
                          fontWeight: FontWeight.bold,
                        ),
                        onSelected: _isActive
                            ? (_) => setState(() => _vehicleType = 'CAR')
                            : null,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                Text(
                  _vehicleType == 'CAR' ? 'Merk & Tipe Mobil' : 'Merk & Tipe Motor',
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: _vehicleNameCtrl,
                  enabled: _isActive,
                  textCapitalization: TextCapitalization.words,
                  decoration: InputDecoration(
                    hintText: _vehicleType == 'CAR'
                        ? 'Contoh: Toyota Avanza Putih'
                        : 'Contoh: Honda Beat Hitam',
                    prefixIcon: Icon(
                      _vehicleType == 'CAR' ? Icons.directions_car : Icons.two_wheeler,
                    ),
                    border: const OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 14),
                const Text(
                  'Nomor Plat Kendaraan',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: _plateCtrl,
                  enabled: _isActive,
                  textCapitalization: TextCapitalization.characters,
                  decoration: const InputDecoration(
                    hintText: 'Contoh: KU 1234 AB',
                    prefixIcon: Icon(Icons.pin_outlined),
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 14),
                const Text(
                  'Wilayah Operasional',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 6),
                StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                  stream: _areasStream,
                  builder: (context, snap) {
                    final docs = snap.data?.docs ?? [];
                    final validIds = docs.map((d) => d.id).toSet();
                    final currentVal =
                        (_areaId != null && validIds.contains(_areaId)) ? _areaId : null;

                    return DropdownButtonFormField<String>(
                      value: currentVal,
                      decoration: const InputDecoration(
                        hintText: 'Pilih wilayah operasional',
                        prefixIcon: Icon(Icons.map_outlined),
                        border: OutlineInputBorder(),
                      ),
                      items: docs
                          .map((d) => DropdownMenuItem<String>(
                                value: d.id,
                                child: Text((d.data()['name'] ?? d.id).toString()),
                              ))
                          .toList(),
                      onChanged: _isActive
                          ? (val) {
                              if (val == null) return;
                              final matched = docs.firstWhere((d) => d.id == val);
                              setState(() {
                                _areaId = val;
                                _areaName = (matched.data()['name'] ?? val).toString();
                              });
                            }
                          : null,
                    );
                  },
                ),
                const SizedBox(height: 16),
                ElevatedButton.icon(
                  onPressed: (_saving || !_isActive) ? null : _saveProfile,
                  icon: const Icon(Icons.save_outlined),
                  label: Text(_saving ? 'Menyimpan...' : 'Simpan Perubahan'),
                ),
                if (!_isActive)
                  const Padding(
                    padding: EdgeInsets.only(top: 8),
                    child: Text(
                      'Akun sedang nonaktif. Hubungi admin untuk mengaktifkan kembali.',
                      style: TextStyle(fontSize: 12, color: GasTechColors.red),
                    ),
                  ),
              ],
            ),
          ),
        ),

        const SizedBox(height: 12),

        // Kartu QRIS Pribadi Kurir
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(Icons.qr_code_2, color: GasTechColors.red),
                    const SizedBox(width: 8),
                    const Expanded(
                      child: Text(
                        'QRIS Pribadi Kurir',
                        style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold),
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: hasQris ? Colors.green.shade100 : Colors.grey.shade200,
                        borderRadius: BorderRadius.circular(20),
                      ),
                      child: Text(
                        hasQris ? 'Terpasang' : 'Belum Ada',
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.bold,
                          color: hasQris ? Colors.green.shade800 : Colors.grey.shade700,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  'Upload gambar QRIS pribadi Anda agar pembayaran QRIS pelanggan langsung masuk ke rekening Anda. Komisi aplikasi 10% tetap terpotong otomatis dari saldo deposit.',
                  style: TextStyle(fontSize: 12, color: Colors.grey.shade600, height: 1.35),
                ),
                if (hasQris) ...[
                  const SizedBox(height: 12),
                  Center(
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(12),
                      child: Image(image: qrisImage, height: 200, fit: BoxFit.contain),
                    ),
                  ),
                ],
                const SizedBox(height: 12),
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: (!_isActive || _uploadingQris) ? null : () => _showQrisOptions(hasQris),
                    icon: const Icon(Icons.qr_code_scanner, color: GasTechColors.red),
                    label: Text(
                      _uploadingQris
                          ? 'Menyimpan QRIS...'
                          : (hasQris ? 'Ganti / Hapus QRIS Pribadi' : 'Upload QRIS Pribadi'),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),

        const SizedBox(height: 12),

        // Pengaturan Akun & Aplikasi (gaya seragam Nujek)
        Card(
          child: Column(
            children: [
              ListTile(
                leading: Container(
                  width: 36,
                  height: 36,
                  decoration: BoxDecoration(
                    color: GasTechColors.red.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(Icons.chat_bubble_outline, color: GasTechColors.red, size: 20),
                ),
                title: const Text('Chat Admin GasTech',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                subtitle: const Text('Hubungi atau balas pesan admin secara langsung',
                    style: TextStyle(fontSize: 12)),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (widget.unreadChatCount > 0)
                      Container(
                        margin: const EdgeInsets.only(right: 6),
                        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                        decoration: BoxDecoration(
                          color: GasTechColors.red,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Text(
                          widget.unreadChatCount > 9 ? '9+' : '${widget.unreadChatCount}',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    const Icon(Icons.chevron_right),
                  ],
                ),
                onTap: widget.onOpenAdminChat,
              ),
              const Divider(height: 1),
              ListTile(
                leading: Container(
                  width: 36,
                  height: 36,
                  decoration: BoxDecoration(
                    color: GasTechColors.red.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(Icons.notifications_outlined, color: GasTechColors.red, size: 20),
                ),
                title: const Text('Pemberitahuan Admin',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                subtitle: const Text('Info, promo, dan pengumuman dari admin',
                    style: TextStyle(fontSize: 12)),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (widget.unreadBroadcastCount > 0)
                      Container(
                        margin: const EdgeInsets.only(right: 6),
                        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                        decoration: BoxDecoration(
                          color: GasTechColors.red,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Text(
                          widget.unreadBroadcastCount > 9 ? '9+' : '${widget.unreadBroadcastCount}',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    const Icon(Icons.chevron_right),
                  ],
                ),
                onTap: widget.onOpenNotifications,
              ),
              const Divider(height: 1),
              ListTile(
                leading: Container(
                  width: 36,
                  height: 36,
                  decoration: BoxDecoration(
                    color: GasTechColors.red.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(Icons.verified_user_outlined, color: GasTechColors.red, size: 20),
                ),
                title: const Text('Perizinan Aplikasi',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                subtitle: const Text('GPS, lokasi latar belakang, notifikasi, kamera & baterai',
                    style: TextStyle(fontSize: 12)),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => showPermissionsSheet(context),
              ),
              const Divider(height: 1),
              ListTile(
                leading: Container(
                  width: 36,
                  height: 36,
                  decoration: BoxDecoration(
                    color: GasTechColors.red.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(Icons.lock_outline, color: GasTechColors.red, size: 20),
                ),
                title: const Text('Ganti Password',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                subtitle: const Text('Ubah password login akun kurir',
                    style: TextStyle(fontSize: 12)),
                trailing: const Icon(Icons.chevron_right),
                onTap: _showChangePasswordDialog,
              ),
              const Divider(height: 1),
              ListTile(
                leading: Container(
                  width: 36,
                  height: 36,
                  decoration: BoxDecoration(
                    color: GasTechColors.red.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Icon(
                    isDark ? Icons.light_mode : Icons.dark_mode,
                    color: GasTechColors.red,
                    size: 20,
                  ),
                ),
                title: Text(
                  isDark ? 'Mode Terang' : 'Mode Gelap',
                  style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                ),
                subtitle: const Text('Ubah tampilan aplikasi', style: TextStyle(fontSize: 12)),
                trailing: Switch(
                  value: isDark,
                  activeColor: GasTechColors.red,
                  onChanged: (_) => widget.onToggleTheme(),
                ),
                onTap: () => widget.onToggleTheme(),
              ),
              const Divider(height: 1),
              ListTile(
                leading: Container(
                  width: 36,
                  height: 36,
                  decoration: BoxDecoration(
                    color: GasTechColors.red.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(Icons.system_update, color: GasTechColors.red, size: 20),
                ),
                title: const Text('Cek Update APK',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                subtitle: const Text('Periksa pembaruan aplikasi',
                    style: TextStyle(fontSize: 12)),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => AppUpdater.checkAndPrompt(context, silentIfLatest: false),
              ),
              const Divider(height: 1),
              ListTile(
                leading: Container(
                  width: 36,
                  height: 36,
                  decoration: BoxDecoration(
                    color: GasTechColors.red.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(Icons.logout, color: GasTechColors.red, size: 20),
                ),
                title: const Text(
                  'Keluar Akun',
                  style: TextStyle(
                      fontSize: 14, color: GasTechColors.red, fontWeight: FontWeight.w700),
                ),
                onTap: _confirmLogout,
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        FutureBuilder<PackageInfo>(
          future: PackageInfo.fromPlatform(),
          builder: (context, snap) {
            final label = snap.hasData
                ? 'GasTech Kurir • v${snap.data!.version} (Build ${snap.data!.buildNumber}) • by Tech Solution'
                : 'GasTech Kurir • by Tech Solution';
            return Center(
              child: Text(
                label,
                style: TextStyle(
                  fontSize: 11,
                  color: isDark ? Colors.white54 : Colors.black45,
                ),
              ),
            );
          },
        ),
        const SizedBox(height: 24),
      ],
    );
  }
}
