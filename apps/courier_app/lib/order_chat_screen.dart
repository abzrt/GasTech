import 'dart:convert';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';
import 'theme.dart';

class OrderChatScreen extends StatefulWidget {
  const OrderChatScreen({
    super.key,
    required this.orderId,
    required this.orderCode,
    required this.customerName,
    required this.courierName,
  });

  final String orderId;
  final String orderCode;
  final String customerName;
  final String courierName;

  @override
  State<OrderChatScreen> createState() => _OrderChatScreenState();
}

class _OrderChatScreenState extends State<OrderChatScreen> {
  late final Stream<DocumentSnapshot<Map<String, dynamic>>> _orderStream;
  late final Stream<QuerySnapshot<Map<String, dynamic>>> _messagesStream;
  final _msgCtrl = TextEditingController();
  final _scrollCtrl = ScrollController();
  bool _sending = false;
  bool _sendingLoc = false;
  bool _sendingPhoto = false;

  @override
  void initState() {
    super.initState();
    _orderStream = FirebaseFirestore.instance.collection('orders').doc(widget.orderId).snapshots();
    _messagesStream = FirebaseFirestore.instance
        .collection('orders')
        .doc(widget.orderId)
        .collection('chatMessages')
        .orderBy('createdAt', descending: false)
        .limit(100)
        .snapshots();
    _clearUnread();
  }

  Future<void> _clearUnread() async {
    try {
      await FirebaseFirestore.instance.collection('orders').doc(widget.orderId).update({
        'courierUnreadChat': 0,
        'updatedAt': FieldValue.serverTimestamp(),
      });
    } catch (_) {}
  }

  @override
  void dispose() {
    _msgCtrl.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  Future<String> _getGatewayUrl() async {
    var baseUrl = 'https://gastech-wa-webhook.vercel.app';
    try {
      final sSnap = await FirebaseFirestore.instance.collection('settings').doc('app').get();
      final cfgUrl = (sSnap.data()?['waGatewayUrl'] ?? '').toString().trim();
      if (cfgUrl.startsWith('http://') || cfgUrl.startsWith('https://')) {
        baseUrl = cfgUrl;
      }
    } catch (_) {}
    return baseUrl.replaceAll(RegExp(r'/+$'), '');
  }

  Future<void> _sendRelay({String? text, String? locationUrl, String? imageBase64}) async {
    final cleanText = (text ?? '').trim();
    final cleanLoc = (locationUrl ?? '').trim();
    final cleanImg = (imageBase64 ?? '').trim();
    if (cleanText.isEmpty && cleanLoc.isEmpty && cleanImg.isEmpty) return;

    setState(() => _sending = true);
    try {
      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
      if (token == null || token.isEmpty) {
        throw Exception('Sesi login habis, silakan login ulang.');
      }
      final baseUrl = await _getGatewayUrl();
      final resp = await http
          .post(
            Uri.parse('$baseUrl/api/wa-send'),
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer $token',
            },
            body: jsonEncode({
              'action': 'order-chat',
              'orderId': widget.orderId,
              'message': cleanText,
              if (cleanLoc.isNotEmpty) 'locationUrl': cleanLoc,
              if (cleanImg.isNotEmpty) 'imageBase64': cleanImg,
            }),
          )
          .timeout(const Duration(seconds: 25));

      if (resp.statusCode < 200 || resp.statusCode >= 300) {
        String errMsg = 'Gagal mengirim pesan';
        try {
          final parsed = jsonDecode(resp.body) as Map<String, dynamic>;
          if (parsed['error'] != null) errMsg = parsed['error'].toString();
        } catch (_) {}
        throw Exception(errMsg);
      }

      if (cleanLoc.isEmpty) _msgCtrl.clear();
      Future.delayed(const Duration(milliseconds: 150), () {
        if (_scrollCtrl.hasClients) {
          _scrollCtrl.animateTo(
            _scrollCtrl.position.maxScrollExtent,
            duration: const Duration(milliseconds: 220),
            curve: Curves.easeOut,
          );
        }
      });
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _pickAndSendPhoto(ImageSource source) async {
    if (_sending || _sendingPhoto) return;
    final messenger = ScaffoldMessenger.of(context);
    try {
      final picker = ImagePicker();
      final picked = await picker.pickImage(
        source: source,
        imageQuality: 60,
        maxWidth: 800,
        maxHeight: 800,
      );
      if (picked == null) return;
      setState(() => _sendingPhoto = true);
      final bytes = await picked.readAsBytes();
      if (bytes.length > 300 * 1024) {
        messenger.showSnackBar(
          const SnackBar(content: Text('Ukuran foto terlalu besar, coba ambil ulang.')),
        );
        return;
      }
      final dataUri = 'data:image/jpeg;base64,${base64Encode(bytes)}';
      await _sendRelay(text: _msgCtrl.text.trim(), imageBase64: dataUri);
    } catch (_) {
      messenger.showSnackBar(
        const SnackBar(content: Text('Gagal mengambil atau mengirim foto.')),
      );
    } finally {
      if (mounted) setState(() => _sendingPhoto = false);
    }
  }

  void _showPhotoPickerSheet() {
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
                'Kirim Foto ke WA Pelanggan',
                style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 8),
              ListTile(
                leading: const Icon(Icons.camera_alt, color: GasTechColors.red),
                title: const Text('Ambil Foto dari Kamera'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndSendPhoto(ImageSource.camera);
                },
              ),
              ListTile(
                leading: const Icon(Icons.photo_library, color: GasTechColors.red),
                title: const Text('Pilih Foto dari Galeri'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndSendPhoto(ImageSource.gallery);
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _shareCurrentGps() async {
    if (_sending || _sendingLoc) return;
    setState(() => _sendingLoc = true);
    final messenger = ScaffoldMessenger.of(context);
    try {
      final enabled = await Geolocator.isLocationServiceEnabled();
      if (!enabled) {
        messenger.showSnackBar(
          const SnackBar(content: Text('GPS belum aktif. Nyalakan GPS terlebih dahulu.')),
        );
        return;
      }
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
        messenger.showSnackBar(
          const SnackBar(content: Text('Izin lokasi dibutuhkan untuk membagikan titik GPS.')),
        );
        return;
      }
      Position? pos;
      try {
        pos = await Geolocator.getCurrentPosition(
          locationSettings: const LocationSettings(
            accuracy: LocationAccuracy.high,
            timeLimit: Duration(seconds: 8),
          ),
        );
      } catch (_) {
        pos = await Geolocator.getLastKnownPosition();
      }
      if (pos == null) {
        messenger.showSnackBar(
          const SnackBar(content: Text('Lokasi GPS belum terbaca. Coba beberapa detik lagi.')),
        );
        return;
      }
      final lat = pos.latitude.toStringAsFixed(6);
      final lng = pos.longitude.toStringAsFixed(6);
      await _sendRelay(
        text: '📍 Ini posisi saya saat ini ya Kak:',
        locationUrl: 'https://maps.google.com/?q=$lat,$lng',
      );
    } finally {
      if (mounted) setState(() => _sendingLoc = false);
    }
  }

  String _formatTime(Timestamp? ts) {
    if (ts == null) return '';
    final dt = ts.toDate();
    final hh = dt.hour.toString().padLeft(2, '0');
    final mm = dt.minute.toString().padLeft(2, '0');
    return '$hh:$mm';
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              widget.customerName.isEmpty ? 'Pelanggan' : widget.customerName,
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold),
            ),
            Text(
              'Order ${widget.orderCode} • Chat via Bot GasTech',
              style: const TextStyle(fontSize: 11, color: Colors.white70),
            ),
          ],
        ),
      ),
      body: StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
        stream: _orderStream,
        builder: (context, orderSnap) {
          final orderStatus = (orderSnap.data?.data()?['status'] ?? '').toString();
          final isClosed = orderStatus == 'COMPLETED' || orderStatus == 'CANCELLED';

          return Column(
        children: [
          Container(
            width: double.infinity,
            color: isClosed
                ? (isDark ? Colors.grey.shade900 : Colors.grey.shade200)
                : (isDark ? Colors.green.shade900.withValues(alpha: 0.4) : Colors.green.shade50),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            child: Row(
              children: [
                Icon(
                  isClosed ? Icons.lock_outline : Icons.verified_user,
                  size: 16,
                  color: isClosed ? Colors.grey.shade600 : Colors.green.shade700,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    isClosed
                        ? 'Sesi chat telah ditutup otomatis karena pesanan ${orderStatus == 'CANCELLED' ? 'dibatalkan' : 'selesai'}.'
                        : 'Chat & lokasi diteruskan lewat Bot Resmi GasTech — nomor pribadi tetap aman.',
                    style: TextStyle(
                      fontSize: 11,
                      color: isClosed
                          ? (isDark ? Colors.white70 : Colors.black54)
                          : (isDark ? Colors.green.shade200 : Colors.green.shade900),
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
              stream: _messagesStream,
              builder: (context, snap) {
                if (snap.connectionState == ConnectionState.waiting && !snap.hasData) {
                  return const Center(child: CircularProgressIndicator());
                }
                final docs = snap.data?.docs ?? [];
                if (docs.isEmpty) {
                  return Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.forum_outlined, size: 48, color: Colors.grey.shade400),
                          const SizedBox(height: 10),
                          const Text(
                            'Belum ada pesan',
                            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Sapa pelanggan di bawah untuk tanya alamat jemput, tujuan, atau detail pesanannya.',
                            textAlign: TextAlign.center,
                            style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                          ),
                          if (!isClosed) ...[
                            const SizedBox(height: 12),
                            Wrap(
                              spacing: 6,
                              runSpacing: 6,
                              alignment: WrapAlignment.center,
                              children: [
                                ActionChip(
                                  label: const Text('Sapa & Tanya Alamat', style: TextStyle(fontSize: 11)),
                                  onPressed: _sending
                                      ? null
                                      : () => _sendRelay(
                                            text:
                                                'Halo Kak, saya ${widget.courierName} kurir GasTech. Boleh info lokasi jemput & tujuannya ya Kak? (Bisa langsung kirim Share Lokasi di sini 🙏)',
                                          ),
                                ),
                                ActionChip(
                                  label: const Text('Saya OTW Jemput', style: TextStyle(fontSize: 11)),
                                  onPressed: _sending
                                      ? null
                                      : () => _sendRelay(
                                            text: 'Baik Kak, saya sedang menuju lokasi sekarang ya 🛵',
                                          ),
                                ),
                              ],
                            ),
                          ],
                        ],
                      ),
                    ),
                  );
                }

                return ListView.builder(
                  controller: _scrollCtrl,
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  itemCount: docs.length,
                  itemBuilder: (context, i) {
                    final m = docs[i].data();
                    final sender = (m['sender'] ?? 'CUSTOMER').toString();
                    final isMe = sender == 'COURIER';
                    final isAdmin = sender == 'ADMIN';
                    final text = (m['text'] ?? '').toString();
                    final locUrl = (m['locationUrl'] ?? '').toString();
                    final imgBase64 = (m['imageBase64'] ?? '').toString();
                    final ts = m['createdAt'] as Timestamp?;

                    Widget? imageWidget;
                    if (imgBase64.startsWith('data:image/')) {
                      final comma = imgBase64.indexOf(',');
                      if (comma != -1) {
                        try {
                          final imgBytes = base64Decode(imgBase64.substring(comma + 1));
                          imageWidget = Padding(
                            padding: const EdgeInsets.only(bottom: 6),
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(10),
                              child: Image.memory(
                                imgBytes,
                                width: 200,
                                height: 200,
                                fit: BoxFit.cover,
                              ),
                            ),
                          );
                        } catch (_) {}
                      }
                    }

                    return Align(
                      alignment: isMe ? Alignment.centerRight : Alignment.centerLeft,
                      child: Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        constraints: BoxConstraints(
                          maxWidth: MediaQuery.of(context).size.width * 0.78,
                        ),
                        decoration: BoxDecoration(
                          color: isMe
                              ? GasTechColors.red
                              : isAdmin
                                  ? Colors.indigo.shade700
                                  : (isDark ? GasTechColors.darkCard : Colors.grey.shade200),
                          borderRadius: BorderRadius.only(
                            topLeft: const Radius.circular(14),
                            topRight: const Radius.circular(14),
                            bottomLeft: Radius.circular(isMe ? 14 : 4),
                            bottomRight: Radius.circular(isMe ? 4 : 14),
                          ),
                        ),
                        child: Column(
                          crossAxisAlignment:
                              isMe ? CrossAxisAlignment.end : CrossAxisAlignment.start,
                          children: [
                            if (!isMe)
                              Padding(
                                padding: const EdgeInsets.only(bottom: 2),
                                child: Text(
                                  isAdmin ? 'Admin GasTech' : (m['senderName'] ?? 'Pelanggan').toString(),
                                  style: TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.bold,
                                    color: isAdmin
                                        ? Colors.white70
                                        : (isDark ? Colors.white60 : Colors.black54),
                                  ),
                                ),
                              ),
                            if (imageWidget != null) imageWidget,
                            Text(
                              text,
                              style: TextStyle(
                                fontSize: 13,
                                color: (isMe || isAdmin)
                                    ? Colors.white
                                    : (isDark ? Colors.white : Colors.black87),
                              ),
                            ),
                            if (locUrl.isNotEmpty) ...[
                              const SizedBox(height: 6),
                              InkWell(
                                onTap: () => launchUrl(
                                  Uri.parse(locUrl),
                                  mode: LaunchMode.externalApplication,
                                ),
                                child: Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                  decoration: BoxDecoration(
                                    color: (isMe || isAdmin)
                                        ? Colors.white.withValues(alpha: 0.2)
                                        : Colors.blue.withValues(alpha: 0.14),
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Icon(
                                        Icons.location_on,
                                        size: 15,
                                        color: (isMe || isAdmin) ? Colors.white : Colors.blue.shade700,
                                      ),
                                      const SizedBox(width: 4),
                                      Text(
                                        'Buka Google Maps',
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.bold,
                                          color: (isMe || isAdmin) ? Colors.white : Colors.blue.shade800,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ],
                            const SizedBox(height: 3),
                            Text(
                              _formatTime(ts),
                              style: TextStyle(
                                fontSize: 10,
                                color: (isMe || isAdmin)
                                    ? Colors.white70
                                    : (isDark ? Colors.white54 : Colors.black45),
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                );
              },
            ),
          ),
          SafeArea(
            top: false,
            child: isClosed
                ? Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                    decoration: BoxDecoration(
                      color: isDark ? GasTechColors.darkCard : Colors.grey.shade100,
                      border: Border(top: BorderSide(color: Colors.grey.withValues(alpha: 0.25))),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(Icons.lock, size: 15, color: Colors.grey.shade600),
                        const SizedBox(width: 6),
                        Flexible(
                          child: Text(
                            'Sesi chat ditutup otomatis karena pesanan telah ${orderStatus == 'CANCELLED' ? 'dibatalkan' : 'selesai'}.',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                              color: isDark ? Colors.white60 : Colors.black54,
                            ),
                          ),
                        ),
                      ],
                    ),
                  )
                : Container(
              padding: const EdgeInsets.fromLTRB(8, 8, 8, 8),
              decoration: BoxDecoration(
                color: isDark ? GasTechColors.darkCard : Colors.white,
                border: Border(top: BorderSide(color: Colors.grey.withValues(alpha: 0.25))),
              ),
              child: Row(
                children: [
                  IconButton(
                    tooltip: 'Kirim Foto (Kamera / Galeri)',
                    onPressed: (_sending || _sendingPhoto) ? null : _showPhotoPickerSheet,
                    icon: _sendingPhoto
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.camera_alt, color: GasTechColors.red),
                  ),
                  IconButton(
                    tooltip: 'Kirim Lokasi GPS Saya',
                    onPressed: (_sending || _sendingLoc) ? null : _shareCurrentGps,
                    icon: _sendingLoc
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.my_location, color: Colors.blue),
                  ),
                  Expanded(
                    child: TextField(
                      controller: _msgCtrl,
                      textInputAction: TextInputAction.send,
                      onSubmitted: (_) => _sendRelay(text: _msgCtrl.text),
                      decoration: const InputDecoration(
                        hintText: 'Ketik pesan ke pelanggan...',
                        border: OutlineInputBorder(),
                        isDense: true,
                        contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  IconButton(
                    style: IconButton.styleFrom(
                      backgroundColor: GasTechColors.red,
                      foregroundColor: Colors.white,
                    ),
                    onPressed: _sending ? null : () => _sendRelay(text: _msgCtrl.text),
                    icon: _sending
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : const Icon(Icons.send, size: 18),
                  ),
                ],
              ),
            ),
          ),
        ],
      );
        },
      ),
    );
  }
}
