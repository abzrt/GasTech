import 'dart:io';
import 'dart:ui' as ui;

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import 'theme.dart';

enum PromoTemplateStyle { story, feed, card }

class PromoTab extends StatefulWidget {
  const PromoTab({super.key, required this.profile});

  final Map<String, dynamic> profile;

  @override
  State<PromoTab> createState() => _PromoTabState();
}

class _PromoTabState extends State<PromoTab> {
  final GlobalKey _posterKey = GlobalKey();
  final TextEditingController _taglineCtrl = TextEditingController(
    text: 'Siap jemput cepat, amanah & ramah!',
  );

  PromoTemplateStyle _style = PromoTemplateStyle.story;
  String _adminWa = '6285188235784';
  bool _sharing = false;

  @override
  void initState() {
    super.initState();
    _loadAdminWa();
  }

  @override
  void dispose() {
    _taglineCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadAdminWa() async {
    try {
      final snap = await FirebaseFirestore.instance.collection('settings').doc('public').get();
      final raw = (snap.data()?['adminWhatsapp'] ?? '').toString().trim();
      if (mounted && raw.isNotEmpty) {
        setState(() => _adminWa = _normalizeWa(raw));
      }
    } catch (_) {}
  }

  String _normalizeWa(String raw) {
    final digits = raw.replaceAll(RegExp(r'[^0-9]'), '');
    if (digits.startsWith('0')) return '62${digits.substring(1)}';
    if (digits.startsWith('62')) return digits;
    return digits;
  }

  String _formatPhoneDisplay(String raw) {
    final clean = _normalizeWa(raw);
    if (clean.startsWith('62')) return '0${clean.substring(2)}';
    return clean.isEmpty ? '-' : clean;
  }

  String get _courierName => (widget.profile['name'] ?? 'Mitra Kurir GasTech').toString().trim();
  String get _vehicleType => (widget.profile['vehicleType'] ?? 'MOTOR').toString().toUpperCase();
  String get _vehicleLabel => _vehicleType == 'CAR' ? 'Antar Jemput (Mobil)' : 'Ojek Motor';
  String get _vehicleName => (widget.profile['vehicleName'] ?? '').toString().trim();
  String get _plate => (widget.profile['plate'] ?? '').toString().trim().toUpperCase();
  String get _areaName {
    final a = (widget.profile['areaName'] ?? '').toString().trim();
    return a.isEmpty ? 'Kabupaten Nunukan' : a;
  }

  String get _activeWa => _adminWa;

  List<String> get _services {
    if (_vehicleType == 'CAR') {
      return const [
        'Antar Jemput (Mobil) Keluarga',
        'Carteran Anak Sekolah',
        'Antar Pelabuhan / Bandara',
        'Kirim Barang Besar',
      ];
    }
    return const [
      'Ojek Motor Cepat',
      'Kirim Barang & Dokumen',
      'Jastip Makanan & Belanja',
      'Carteran Anak Sekolah',
    ];
  }

  String _buildCaption() {
    final waDisplay = _formatPhoneDisplay(_activeWa);
    final waLink = _activeWa.isNotEmpty
        ? 'https://wa.me/$_activeWa?text=Halo%20GasTech'
        : 'https://gastech.my.id';
    final vehicleInfo = [
      _vehicleLabel,
      if (_vehicleName.isNotEmpty && _vehicleName != '-') _vehicleName,
      if (_plate.isNotEmpty && _plate != '-') '($_plate)',
    ].join(' ');
    final tagline = _taglineCtrl.text.trim();
    final servicesText = _services.map((s) => '• $s').join('\n');

    return '🚀 *BUTUH ANTAR CEPAT DI ${_areaName.toUpperCase()}?*\n'
        'Pesan lewat *GasTech Nunukan* — Direkomendasikan oleh Mitra Resmi *$_courierName*!\n\n'
        '🏍️ Armada: $vehicleInfo\n'
        '📍 Area: $_areaName\n'
        '💰 Tarif motor mulai dari 10 ribuan • Bayar QRIS / Cash (COD)\n\n'
        'Layanan siap jalan:\n'
        '$servicesText\n'
        '${tagline.isNotEmpty ? '\n"$tagline"\n' : ''}\n'
        '📲 Pesan Cepat via WA Resmi GasTech: $waDisplay\n'
        '👉 $waLink\n'
        '🌐 Lacak pesanan realtime: https://gastech.my.id • by Tech Solution';
  }

  Future<void> _copyCaption() async {
    await Clipboard.setData(ClipboardData(text: _buildCaption()));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('Teks promosi disalin! Siap ditempel ke WhatsApp, Facebook, atau IG.'),
      ),
    );
  }

  Future<void> _generateAndSharePoster() async {
    setState(() => _sharing = true);
    try {
      await Future<void>.delayed(const Duration(milliseconds: 80));
      final boundary = _posterKey.currentContext?.findRenderObject() as RenderRepaintBoundary?;
      if (boundary == null) {
        throw Exception('Poster belum siap dirender. Coba lagi.');
      }
      final ui.Image image = await boundary.toImage(pixelRatio: 3.0);
      final byteData = await image.toByteData(format: ui.ImageByteFormat.png);
      if (byteData == null) {
        throw Exception('Gagal mengonversi poster ke PNG.');
      }
      final bytes = byteData.buffer.asUint8List();
      final dir = await getTemporaryDirectory();
      final safeName = _courierName.toLowerCase().replaceAll(RegExp(r'[^a-z0-9]+'), '-');
      final file = File(
        '${dir.path}/gastech-promo-$safeName-${_style.name}-${DateTime.now().millisecondsSinceEpoch}.png',
      );
      await file.writeAsBytes(bytes, flush: true);

      await Share.shareXFiles(
        [XFile(file.path)],
        text: _buildCaption(),
        subject: 'Promosi Kurir GasTech - $_courierName',
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Gagal membagikan poster: $e')),
      );
    } finally {
      if (mounted) setState(() => _sharing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const Text(
          'Media Promosi Kurir',
          style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 4),
        Text(
          'Generate poster promosi resmi dengan profil & armada Anda serta kontak Bot WA Resmi GasTech untuk dibagikan ke Status WA, IG, atau Facebook.',
          style: TextStyle(
            fontSize: 12,
            color: isDark ? Colors.grey.shade400 : Colors.grey.shade700,
          ),
        ),
        const SizedBox(height: 14),

        // Pilihan Template (3 tombol sejajar rapi)
        Row(
          children: [
            for (final opt in [
              (style: PromoTemplateStyle.story, title: 'Status WA', sub: '9:16'),
              (style: PromoTemplateStyle.feed, title: 'Feed Persegi', sub: '1:1'),
              (style: PromoTemplateStyle.card, title: 'Kartu Mitra', sub: 'Profil'),
            ]) ...[
              if (opt.style != PromoTemplateStyle.story) const SizedBox(width: 8),
              Expanded(
                child: GestureDetector(
                  onTap: () => setState(() => _style = opt.style),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 180),
                    padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 6),
                    decoration: BoxDecoration(
                      color: _style == opt.style
                          ? GasTechColors.red
                          : (isDark ? GasTechColors.darkCard : Colors.white),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: _style == opt.style
                            ? GasTechColors.red
                            : (isDark ? Colors.white12 : Colors.grey.shade300),
                      ),
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          opt.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: _style == opt.style
                                ? Colors.white
                                : (isDark ? Colors.white : GasTechColors.black),
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          opt.sub,
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w500,
                            color: _style == opt.style
                                ? Colors.white70
                                : (isDark ? Colors.white54 : Colors.grey.shade600),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ],
        ),
        const SizedBox(height: 12),

        // Kustomisasi singkat
        const Text(
          'Tagline / Slogan Promosi Anda',
          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 6),
        TextField(
          controller: _taglineCtrl,
          maxLength: 60,
          onChanged: (_) => setState(() {}),
          decoration: const InputDecoration(
            hintText: 'Contoh: Siap jemput cepat, amanah & ramah!',
            border: OutlineInputBorder(),
            isDense: true,
            counterText: '',
          ),
        ),
        const SizedBox(height: 14),

        // Preview Poster yang di-capture jadi PNG HD
        Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 360),
            child: RepaintBoundary(
              key: _posterKey,
              child: _buildPosterCanvas(),
            ),
          ),
        ),
        const SizedBox(height: 18),

        // Tombol Aksi
        ElevatedButton.icon(
          onPressed: _sharing ? null : _generateAndSharePoster,
          icon: _sharing
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                )
              : const Icon(Icons.share),
          label: Text(_sharing ? 'Membuat Poster PNG...' : 'Generate & Bagikan Poster'),
        ),
        const SizedBox(height: 10),
        OutlinedButton.icon(
          onPressed: _copyCaption,
          style: OutlinedButton.styleFrom(
            minimumSize: const Size.fromHeight(46),
            side: const BorderSide(color: GasTechColors.red),
            foregroundColor: GasTechColors.red,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
          ),
          icon: const Icon(Icons.copy, size: 18),
          label: const Text(
            'Salin Teks Promosi WA / Sosmed',
            style: TextStyle(fontWeight: FontWeight.w700),
          ),
        ),
        const SizedBox(height: 24),
      ],
    );
  }

  Widget _buildPosterCanvas() {
    switch (_style) {
      case PromoTemplateStyle.story:
        return _buildStoryPoster();
      case PromoTemplateStyle.feed:
        return _buildFeedPoster();
      case PromoTemplateStyle.card:
        return _buildCardPoster();
    }
  }

  Widget _buildStoryPoster() {
    final tagline = _taglineCtrl.text.trim();
    return AspectRatio(
      aspectRatio: 9 / 16,
      child: Container(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(20),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF1A0B0B), Color(0xFF111111), Color(0xFF0A0A0C)],
          ),
          border: Border.all(color: const Color(0xFF2E2E34), width: 1.5),
        ),
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Brand Header
            Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(10),
                  child: Image.asset('assets/logo.jpg', width: 40, height: 40, fit: BoxFit.cover),
                ),
                const SizedBox(width: 10),
                const Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Text(
                          'Gas',
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 20,
                            fontWeight: FontWeight.w900,
                            letterSpacing: -0.5,
                          ),
                        ),
                        Text(
                          'Tech',
                          style: TextStyle(
                            color: GasTechColors.red,
                            fontSize: 20,
                            fontWeight: FontWeight.w900,
                            letterSpacing: -0.5,
                          ),
                        ),
                      ],
                    ),
                    Text(
                      'KURIR ONLINE NUNUKAN',
                      style: TextStyle(
                        color: Color(0xFFA1A1AA),
                        fontSize: 9,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 1.2,
                      ),
                    ),
                  ],
                ),
                const Spacer(),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: const Color(0x33D32F2F),
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: const Color(0x88D32F2F)),
                  ),
                  child: const Text(
                    'MITRA RESMI',
                    style: TextStyle(
                      color: Color(0xFFFCA5A5),
                      fontSize: 9,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 18),

            // Headline
            const Text(
              'BUTUH ANTAR CEPAT\n& JASTIP HARI INI?',
              style: TextStyle(
                color: Colors.white,
                fontSize: 22,
                fontWeight: FontWeight.w900,
                height: 1.15,
                letterSpacing: -0.4,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              tagline.isEmpty ? 'Siap jemput cepat, amanah & ramah!' : tagline,
              style: const TextStyle(color: Color(0xFFD4D4D8), fontSize: 12),
            ),
            const SizedBox(height: 16),

            // Courier Spotlight Card
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: const Color(0xFF18181B),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: const Color(0xFF2E2E34)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Container(
                        width: 42,
                        height: 42,
                        decoration: BoxDecoration(
                          color: GasTechColors.red,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Icon(
                          _vehicleType == 'CAR' ? Icons.directions_car : Icons.two_wheeler,
                          color: Colors.white,
                          size: 24,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              _courierName,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 16,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              '$_vehicleLabel${_vehicleName.isNotEmpty && _vehicleName != '-' ? ' • $_vehicleName' : ''}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(color: Color(0xFFA1A1AA), fontSize: 11),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      if (_plate.isNotEmpty && _plate != '-')
                        _infoChip(Icons.confirmation_number, _plate),
                      _infoChip(Icons.location_on, _areaName),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            // Services Grid
            const Text(
              'LAYANAN SIAP JALAN',
              style: TextStyle(
                color: Color(0xFFA1A1AA),
                fontSize: 10,
                fontWeight: FontWeight.w700,
                letterSpacing: 1.0,
              ),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: _services
                  .map(
                    (s) => Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                      decoration: BoxDecoration(
                        color: const Color(0xFF1F1F24),
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: const Color(0xFF33333A)),
                      ),
                      child: Text(
                        '✓ $s',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  )
                  .toList(),
            ),
            const Spacer(),

            // Price & Payment Bar
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(
                color: const Color(0x22D32F2F),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0x66D32F2F)),
              ),
              child: const Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'Tarif Mulai 10 Ribuan',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  Text(
                    'QRIS & COD',
                    style: TextStyle(
                      color: Color(0xFFFCA5A5),
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 10),

            // WhatsApp CTA Box
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(
                color: const Color(0xFF15803D),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const Icon(Icons.chat, color: Colors.white, size: 18),
                  const SizedBox(width: 8),
                  Text(
                    'WA: ${_formatPhoneDisplay(_activeWa)}',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 15,
                      fontWeight: FontWeight.w900,
                      letterSpacing: 0.3,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 10),
            const Center(
              child: Text(
                'gastech.my.id • by Tech Solution',
                style: TextStyle(color: Color(0xFFA1A1AA), fontSize: 10, fontWeight: FontWeight.w600),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildFeedPoster() {
    final tagline = _taglineCtrl.text.trim();
    return AspectRatio(
      aspectRatio: 1,
      child: Container(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(20),
          gradient: const LinearGradient(
            begin: Alignment.topRight,
            end: Alignment.bottomLeft,
            colors: [Color(0xFF280B0B), Color(0xFF111111)],
          ),
          border: Border.all(color: const Color(0xFF2E2E34), width: 1.5),
        ),
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(8),
                  child: Image.asset('assets/logo.jpg', width: 32, height: 32, fit: BoxFit.cover),
                ),
                const SizedBox(width: 8),
                const Text(
                  'Gas',
                  style: TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w900),
                ),
                const Text(
                  'Tech',
                  style: TextStyle(color: GasTechColors.red, fontSize: 18, fontWeight: FontWeight.w900),
                ),
                const Spacer(),
                Text(
                  _areaName,
                  style: const TextStyle(
                    color: Color(0xFFFCA5A5),
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Text(
              '$_courierName • $_vehicleLabel',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 19,
                fontWeight: FontWeight.w900,
              ),
            ),
            Text(
              '${_vehicleName.isNotEmpty && _vehicleName != '-' ? '$_vehicleName • ' : ''}${_plate.isNotEmpty && _plate != '-' ? _plate : 'Mitra Resmi GasTech'}',
              style: const TextStyle(color: Color(0xFFA1A1AA), fontSize: 11),
            ),
            if (tagline.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(
                '"$tagline"',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  color: Color(0xFFE4E4E7),
                  fontSize: 11,
                  fontStyle: FontStyle.italic,
                ),
              ),
            ],
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: _services
                  .map(
                    (s) => Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                      decoration: BoxDecoration(
                        color: const Color(0xFF1D1D22),
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        '✓ $s',
                        style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w600),
                      ),
                    ),
                  )
                  .toList(),
            ),
            const Spacer(),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(
                color: const Color(0xFF15803D),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'WA: ${_formatPhoneDisplay(_activeWa)}',
                    style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w900),
                  ),
                  const Text(
                    'Mulai 10rb • QRIS/COD',
                    style: TextStyle(color: Color(0xFFDCFCE7), fontSize: 10, fontWeight: FontWeight.w700),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 6),
            const Center(
              child: Text(
                'gastech.my.id • by Tech Solution',
                style: TextStyle(color: Color(0xFFA1A1AA), fontSize: 10, fontWeight: FontWeight.w600),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildCardPoster() {
    final tagline = _taglineCtrl.text.trim();
    return AspectRatio(
      aspectRatio: 16 / 10,
      child: Container(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(18),
          gradient: const LinearGradient(
            begin: Alignment.centerLeft,
            end: Alignment.centerRight,
            colors: [Color(0xFF111111), Color(0xFF220A0A)],
          ),
          border: Border.all(color: GasTechColors.red, width: 1.5),
        ),
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(8),
                  child: Image.asset('assets/logo.jpg', width: 34, height: 34, fit: BoxFit.cover),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        _courierName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 16,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                      Text(
                        'Mitra $_vehicleLabel • $_areaName',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 10, fontWeight: FontWeight.w700),
                      ),
                    ],
                  ),
                ),
                if (_plate.isNotEmpty && _plate != '-')
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    decoration: BoxDecoration(
                      color: const Color(0xFF1F1F24),
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: const Color(0xFF3F3F46)),
                    ),
                    child: Text(
                      _plate,
                      style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w800),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 10),
            Text(
              tagline.isEmpty ? 'Siap jemput cepat, amanah & ramah!' : tagline,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Color(0xFFD4D4D8), fontSize: 11),
            ),
            const SizedBox(height: 6),
            Text(
              _services.join(' • '),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Color(0xFFA1A1AA), fontSize: 10),
            ),
            const Spacer(),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: const Color(0xFF15803D),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    'WA: ${_formatPhoneDisplay(_activeWa)}',
                    style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w900),
                  ),
                ),
                const Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Text(
                      'GasTech Nunukan',
                      style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w800),
                    ),
                    Text(
                      'gastech.my.id • by Tech Solution',
                      style: TextStyle(color: Color(0xFFA1A1AA), fontSize: 9),
                    ),
                  ],
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _infoChip(IconData icon, String label) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: const Color(0xFF27272A),
        borderRadius: BorderRadius.circular(6),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, color: const Color(0xFFFCA5A5), size: 12),
          const SizedBox(width: 4),
          Text(
            label,
            style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w700),
          ),
        ],
      ),
    );
  }
}
