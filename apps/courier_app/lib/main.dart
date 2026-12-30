import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart' show defaultTargetPlatform, TargetPlatform;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import 'chat_screen.dart';
import 'local_notif.dart';
import 'notifications_screen.dart';
import 'order_chat_screen.dart';
import 'permissions_helper.dart';
import 'profile_tab.dart';
import 'promo_tab.dart';
import 'splash_screen.dart';
import 'theme.dart';
import 'updater.dart';

final ValueNotifier<ThemeMode> themeModeNotifier = ValueNotifier(ThemeMode.light);

@pragma('vm:entry-point')
Future<void> _firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  try {
    await Firebase.initializeApp();
  } catch (_) {}
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp();
  FirebaseMessaging.onBackgroundMessage(_firebaseMessagingBackgroundHandler);
  await LocalNotifService.init();
  final prefs = await SharedPreferences.getInstance();
  if (prefs.getBool('dark_mode') == true) {
    themeModeNotifier.value = ThemeMode.dark;
  }
  runApp(const GasTechCourierApp());
}

Future<void> toggleDarkMode() async {
  final next = themeModeNotifier.value == ThemeMode.dark ? ThemeMode.light : ThemeMode.dark;
  themeModeNotifier.value = next;
  final prefs = await SharedPreferences.getInstance();
  await prefs.setBool('dark_mode', next == ThemeMode.dark);
}

String phoneToEmail(String raw) {
  var p = raw.replaceAll(RegExp(r'[^0-9]'), '');
  if (p.startsWith('0')) {
    p = '62${p.substring(1)}';
  } else if (p.startsWith('8')) {
    p = '62$p';
  }
  return '$p@kurir.gastech.my.id';
}

String normalizeWa(String raw) {
  var p = raw.replaceAll(RegExp(r'[^0-9]'), '');
  if (p.startsWith('0')) {
    p = '62${p.substring(1)}';
  } else if (p.startsWith('8')) {
    p = '62$p';
  }
  return p;
}

String maskWa(String raw) {
  final p = normalizeWa(raw);
  if (p.length <= 6) return '••••••';
  return '${p.substring(0, 5)}••••${p.substring(p.length - 2)}';
}

String formatRp(num value) {
  final n = value.round();
  final neg = n < 0;
  final s = n.abs().toString().replaceAllMapped(
        RegExp(r'(\d{1,3})(?=(\d{3})+(?!\d))'),
        (m) => '${m[1]}.',
      );
  return '${neg ? '-' : ''}Rp$s';
}

Future<bool> sendOrderEventWa(String orderId, String action) async {
  try {
    final token = await FirebaseAuth.instance.currentUser?.getIdToken();
    if (token == null || token.isEmpty) return false;

    var baseUrl = 'https://gastech-wa-webhook.vercel.app';
    try {
      final sSnap = await FirebaseFirestore.instance.collection('settings').doc('app').get();
      final cfgUrl = (sSnap.data()?['waGatewayUrl'] ?? '').toString().trim();
      if (cfgUrl.startsWith('http://') || cfgUrl.startsWith('https://')) {
        baseUrl = cfgUrl;
      }
    } catch (_) {}
    baseUrl = baseUrl.replaceAll(RegExp(r'/+$'), '');

    final resp = await http
        .post(
          Uri.parse('$baseUrl/api/wa-send'),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode({
            'action': action,
            'orderId': orderId,
          }),
        )
        .timeout(const Duration(seconds: 15));
    return resp.statusCode >= 200 && resp.statusCode < 300;
  } catch (_) {
    return false;
  }
}

Future<void> openGoogleMapsNav(dynamic lat, dynamic lng, String fallbackAddress) async {
  final Uri uri;
  if (lat is num && lng is num && (lat != 0 || lng != 0)) {
    uri = Uri.parse('https://www.google.com/maps/dir/?api=1&destination=$lat,$lng');
  } else {
    uri = Uri.parse(
      'https://www.google.com/maps/search/?api=1&query=${Uri.encodeComponent('$fallbackAddress Nunukan')}',
    );
  }
  await launchUrl(uri, mode: LaunchMode.externalApplication);
}

Future<void> syncPublicTracking({
  required String code,
  required String status,
  required String serviceType,
  required String areaName,
  String? courierId,
  String? courierName,
  String? courierPlate,
  String? courierPhotoUrl,
  double? courierLat,
  double? courierLng,
}) async {
  if (code.isEmpty) return;
  try {
    await FirebaseFirestore.instance.collection('publicTracking').doc(code).set({
      'code': code,
      'status': status,
      'serviceType': serviceType,
      'areaName': areaName.isEmpty ? 'Pulau Nunukan' : areaName,
      if (courierId != null) 'courierId': courierId,
      'courierName': courierName,
      if (courierPlate != null) 'courierPlate': courierPlate,
      if (courierPhotoUrl != null && courierPhotoUrl.isNotEmpty) 'courierPhotoUrl': courierPhotoUrl,
      if (courierLat != null) 'courierLat': courierLat,
      if (courierLng != null) 'courierLng': courierLng,
      'updatedAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));
  } catch (_) {}
}

const _statusFlow = ['ACCEPTED', 'AT_PICKUP', 'ON_TRIP', 'ARRIVED'];
const _statusLabel = {
  'PENDING_ADMIN': 'Konfirmasi Admin',
  'WAITING_PAYMENT': 'Menunggu Bayar Awal',
  'SEARCHING': 'Orderan Masuk',
  'ACCEPTED': 'Menuju Jemput',
  'AT_PICKUP': 'Tiba di Jemput',
  'ON_TRIP': 'Dalam Perjalanan',
  'ARRIVED': 'Sampai Tujuan',
  'COMPLETED': 'Selesai',
  'CANCELLED': 'Dibatalkan',
};

const _serviceLabel = {
  'RIDE': 'Ojek Motor',
  'SEND': 'Kirim Barang',
  'SHOP': 'Jastip / Titip Beli',
  'CHARTER': 'Carteran Sekolah',
};

String serviceDisplayName(Map<String, dynamic> order) {
  final st = (order['serviceType'] ?? '').toString();
  final vt = (order['vehicleType'] ?? '').toString();
  if (st == 'RIDE' && vt == 'CAR') return 'Antar Jemput (Mobil)';
  return _serviceLabel[st] ?? st;
}

String pickupLabelFor(String? serviceType) {
  switch (serviceType) {
    case 'SHOP':
      return 'Lokasi Beli';
    case 'SEND':
      return 'Ambil Barang';
    case 'CHARTER':
      return 'Jemput (Rumah)';
    default:
      return 'Jemput';
  }
}

String dropoffLabelFor(String? serviceType) {
  switch (serviceType) {
    case 'SHOP':
      return 'Antar ke';
    case 'SEND':
      return 'Kirim ke';
    case 'CHARTER':
      return 'Sekolah / Tujuan';
    default:
      return 'Tujuan';
  }
}

const _nextActionLabel = {
  'ACCEPTED': 'Tiba di Titik Jemput',
  'AT_PICKUP': 'Mulai Pengantaran',
  'ON_TRIP': 'Sampai di Tujuan',
};

String statusLabelFor(String status, String serviceType) {
  if (serviceType == 'SHOP') {
    if (status == 'ACCEPTED') return 'Menuju Toko';
    if (status == 'AT_PICKUP') return 'Di Toko / Belanja';
    if (status == 'ON_TRIP') return 'Menuju Pelanggan';
  } else if (serviceType == 'SEND') {
    if (status == 'ACCEPTED') return 'Menuju Pengirim';
    if (status == 'AT_PICKUP') return 'Ambil Barang';
    if (status == 'ON_TRIP') return 'Mengantar Barang';
  }
  return _statusLabel[status] ?? status;
}

String nextActionLabelFor(String status, String serviceType) {
  if (serviceType == 'SHOP') {
    if (status == 'ACCEPTED') return 'Sudah di Toko / Belanja';
    if (status == 'AT_PICKUP') return 'Selesai Belanja & Antar';
    if (status == 'ON_TRIP') return 'Sampai di Tujuan';
  } else if (serviceType == 'SEND') {
    if (status == 'ACCEPTED') return 'Tiba di Pengirim / Ambil Barang';
    if (status == 'AT_PICKUP') return 'Mulai Antar Barang';
    if (status == 'ON_TRIP') return 'Sampai di Tujuan';
  }
  return _nextActionLabel[status] ?? 'Lanjutkan';
}

class GasTechCourierApp extends StatelessWidget {
  const GasTechCourierApp({super.key});

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<ThemeMode>(
      valueListenable: themeModeNotifier,
      builder: (_, mode, __) => MaterialApp(
        title: 'GasTech Kurir',
        debugShowCheckedModeBanner: false,
        theme: buildGasTechTheme(),
        darkTheme: buildGasTechDarkTheme(),
        themeMode: mode,
        home: const _AppGate(),
      ),
    );
  }
}

class _AppGate extends StatefulWidget {
  const _AppGate();

  @override
  State<_AppGate> createState() => _AppGateState();
}

class _AppGateState extends State<_AppGate> {
  late final Stream<User?> _authStream;
  bool _splashDone = false;

  @override
  void initState() {
    super.initState();
    _authStream = FirebaseAuth.instance.authStateChanges();
    Future.delayed(const Duration(milliseconds: 1400), () {
      if (mounted) setState(() => _splashDone = true);
    });
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: _authStream,
      builder: (context, snap) {
        final Widget child;
        if (!_splashDone || (snap.connectionState == ConnectionState.waiting && !snap.hasData)) {
          child = const SplashScreen(key: ValueKey('splash'));
        } else if (snap.data != null) {
          child = HomeScreen(key: ValueKey('home_${snap.data!.uid}'), uid: snap.data!.uid);
        } else {
          child = const LoginScreen(key: ValueKey('login'));
        }
        return AnimatedSwitcher(
          duration: const Duration(milliseconds: 400),
          child: child,
        );
      },
    );
  }
}

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _phoneCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _phoneCtrl.dispose();
    _passCtrl.dispose();
    super.dispose();
  }

  Future<void> _login() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await FirebaseAuth.instance.signInWithEmailAndPassword(
        email: phoneToEmail(_phoneCtrl.text.trim()),
        password: _passCtrl.text,
      );
    } on FirebaseAuthException catch (e) {
      setState(() => _error = e.message ?? 'Nomor HP atau password salah');
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      backgroundColor: isDark ? GasTechColors.darkBg : GasTechColors.surface,
      body: SingleChildScrollView(
        child: Column(
          children: [
            // Header melengkung merah khas GasTech (gaya Nujek)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.fromLTRB(24, 68, 24, 52),
              decoration: const BoxDecoration(
                gradient: LinearGradient(
                  colors: [GasTechColors.red, GasTechColors.redDark],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.vertical(bottom: Radius.circular(32)),
              ),
              child: Column(
                children: [
                  Container(
                    padding: const EdgeInsets.all(4),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(20),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withValues(alpha: 0.18),
                          blurRadius: 16,
                          offset: const Offset(0, 6),
                        ),
                      ],
                    ),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(16),
                      child: Image.asset('assets/logo.jpg', width: 72, height: 72, fit: BoxFit.cover),
                    ),
                  ),
                  const SizedBox(height: 14),
                  const Text(
                    'GasTech Kurir Nunukan',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 22,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.2,
                    ),
                  ),
                  const SizedBox(height: 4),
                  const Text(
                    'Aplikasi Mitra Kurir • by Tech Solution',
                    style: TextStyle(color: Colors.white70, fontSize: 12),
                  ),
                ],
              ),
            ),
            Transform.translate(
              offset: const Offset(0, -28),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: Card(
                  elevation: 4,
                  shadowColor: Colors.black.withValues(alpha: 0.12),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
                  child: Padding(
                    padding: const EdgeInsets.all(22),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Text(
                          'Masuk Akun Kurir',
                          style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Gunakan nomor HP & password yang terdaftar di Admin GasTech.',
                          style: TextStyle(
                            fontSize: 12,
                            color: isDark ? Colors.white60 : Colors.grey.shade600,
                          ),
                        ),
                        const SizedBox(height: 18),
                        const Text('Nomor HP',
                            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                        const SizedBox(height: 6),
                        TextField(
                          controller: _phoneCtrl,
                          keyboardType: TextInputType.phone,
                          decoration: const InputDecoration(
                            hintText: '0812xxxxxxxx',
                            prefixIcon: Icon(Icons.phone_android, size: 20),
                          ),
                        ),
                        const SizedBox(height: 12),
                        const Text('Password',
                            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                        const SizedBox(height: 6),
                        TextField(
                          controller: _passCtrl,
                          obscureText: true,
                          decoration: const InputDecoration(
                            hintText: 'Masukkan password',
                            prefixIcon: Icon(Icons.lock_outline, size: 20),
                          ),
                        ),
                        if (_error != null) ...[
                          const SizedBox(height: 12),
                          Text(_error!, style: const TextStyle(color: GasTechColors.red, fontSize: 12)),
                        ],
                        const SizedBox(height: 20),
                        ElevatedButton(
                          onPressed: _busy ? null : _login,
                          child: Text(_busy ? 'Memproses...' : 'Masuk Sekarang'),
                        ),
                        const SizedBox(height: 14),
                        FutureBuilder<PackageInfo>(
                          future: PackageInfo.fromPlatform(),
                          builder: (context, snap) {
                            if (!snap.hasData) return const SizedBox.shrink();
                            return Text(
                              'v${snap.data!.version} (Build ${snap.data!.buildNumber}) • gastech.my.id',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontSize: 11,
                                color: isDark ? Colors.white38 : Colors.black45,
                              ),
                            );
                          },
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.uid});
  final String uid;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  late final DocumentReference<Map<String, dynamic>> _docRef;
  late final Stream<DocumentSnapshot<Map<String, dynamic>>> _courierStream;
  late final Stream<QuerySnapshot<Map<String, dynamic>>> _broadcastsStream;
  late final Stream<DocumentSnapshot<Map<String, dynamic>>> _chatStream;
  late final Stream<QuerySnapshot<Map<String, dynamic>>> _myOrdersStream;
  late final Stream<QuerySnapshot<Map<String, dynamic>>> _incomingOrdersStream;
  late final Stream<DocumentSnapshot<Map<String, dynamic>>> _settingsStream;
  int _tabIndex = 0;
  StreamSubscription<Position>? _gpsSub;
  StreamSubscription<ServiceStatus>? _gpsServiceSub;
  Timer? _netTimer;
  Timer? _heartbeatTimer;
  bool _gpsEnabled = true;
  bool _hasInternet = true;
  final Set<String> _alertedOrderIds = {};
  final Set<String> _alertedBroadcastIds = {};
  Set<String> _readBroadcastIds = {};
  int _lastChatUnread = 0;
  String _lastChatText = '';
  OverlayEntry? _chatBannerEntry;
  Timer? _chatBannerTimer;
  OverlayEntry? _orderBannerEntry;
  Timer? _orderBannerTimer;
  StreamSubscription<QuerySnapshot<Map<String, dynamic>>>? _incomingOrdersSub;
  StreamSubscription<String>? _fcmRefreshSub;
  StreamSubscription<RemoteMessage>? _fcmFgSub;
  StreamSubscription<RemoteMessage>? _fcmOpenSub;
  VoidCallback? _openAdminChatCallback;
  bool _courierOnlineAndActive = false;
  String _courierVehicleType = 'MOTOR';

  void _dismissFloatingOrderBanner() {
    _orderBannerTimer?.cancel();
    _orderBannerTimer = null;
    _orderBannerEntry?.remove();
    _orderBannerEntry = null;
  }

  void _goToHomeOrdersTab() {
    if (!mounted) return;
    Navigator.of(context).popUntil((route) => route.isFirst);
    if (_tabIndex != 0) {
      setState(() => _tabIndex = 0);
    }
  }

  void _showFloatingOrderBanner(String title, String body) {
    if (!mounted) return;
    _dismissFloatingOrderBanner();
    final overlay = Overlay.maybeOf(context);
    if (overlay == null) return;

    final entry = OverlayEntry(
      builder: (ctx) {
        final topPad = MediaQuery.of(ctx).padding.top + 8;
        return Positioned(
          top: topPad,
          left: 14,
          right: 14,
          child: Material(
            color: Colors.transparent,
            child: GestureDetector(
              onTap: () {
                _dismissFloatingOrderBanner();
                _goToHomeOrdersTab();
              },
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
                decoration: BoxDecoration(
                  gradient: const LinearGradient(
                    colors: [GasTechColors.red, Color(0xFFB71C1C)],
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(
                    color: Colors.white.withValues(alpha: 0.35),
                    width: 1.2,
                  ),
                  boxShadow: [
                    BoxShadow(
                      color: GasTechColors.red.withValues(alpha: 0.45),
                      blurRadius: 20,
                      offset: const Offset(0, 8),
                    ),
                  ],
                ),
                child: Row(
                  children: [
                    Container(
                      width: 42,
                      height: 42,
                      decoration: BoxDecoration(
                        color: Colors.white.withValues(alpha: 0.2),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(
                        Icons.delivery_dining_rounded,
                        color: Colors.white,
                        size: 24,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  title,
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.w800,
                                  ),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                decoration: BoxDecoration(
                                  color: Colors.white,
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: const Text(
                                  'Lihat ›',
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w800,
                                    color: GasTechColors.red,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 3),
                          Text(
                            body,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 12,
                              color: Colors.white.withValues(alpha: 0.92),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 6),
                    InkWell(
                      onTap: _dismissFloatingOrderBanner,
                      borderRadius: BorderRadius.circular(20),
                      child: const Padding(
                        padding: EdgeInsets.all(4),
                        child: Icon(Icons.close, size: 16, color: Colors.white70),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );

    _orderBannerEntry = entry;
    overlay.insert(entry);
    _orderBannerTimer = Timer(const Duration(seconds: 8), _dismissFloatingOrderBanner);
  }

  Future<void> _initFcmPush() async {
    try {
      final messaging = FirebaseMessaging.instance;
      await messaging.requestPermission(alert: true, badge: true, sound: true);
      final token = await messaging.getToken();
      if (token != null && token.isNotEmpty) {
        await _docRef.update({
          'fcmToken': token,
          'updatedAt': FieldValue.serverTimestamp(),
        }).catchError((_) {});
      }
      _fcmRefreshSub = messaging.onTokenRefresh.listen((nextToken) {
        if (nextToken.isNotEmpty) {
          _docRef.update({
            'fcmToken': nextToken,
            'updatedAt': FieldValue.serverTimestamp(),
          }).catchError((_) {});
        }
      });
      _fcmFgSub = FirebaseMessaging.onMessage.listen((msg) {
        if (!mounted) return;
        final type = msg.data['type']?.toString();
        if (type == 'new_order') {
          final title = msg.notification?.title ?? msg.data['title']?.toString() ?? '🛵 Orderan Baru Masuk!';
          final body = msg.notification?.body ??
              msg.data['body']?.toString() ??
              'Segera buka Beranda untuk menerima orderan!';
          SystemSound.play(SystemSoundType.alert);
          HapticFeedback.heavyImpact();
          _showFloatingOrderBanner(title, body);
        }
      });
      _fcmOpenSub = FirebaseMessaging.onMessageOpenedApp.listen((msg) {
        if (!mounted) return;
        final type = msg.data['type']?.toString();
        if (type == 'admin_chat') {
          _openAdminChatCallback?.call();
        } else if (type == 'new_order') {
          _goToHomeOrdersTab();
        }
      });
      final initial = await messaging.getInitialMessage();
      if (initial != null && mounted) {
        final type = initial.data['type']?.toString();
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (type == 'admin_chat') {
            _openAdminChatCallback?.call();
          } else if (type == 'new_order') {
            _goToHomeOrdersTab();
          }
        });
      }
    } catch (_) {}
  }

  void _dismissFloatingChatBanner() {
    _chatBannerTimer?.cancel();
    _chatBannerTimer = null;
    _chatBannerEntry?.remove();
    _chatBannerEntry = null;
  }

  void _showFloatingAdminChatBanner(String message, VoidCallback onOpenChat) {
    if (!mounted) return;
    _dismissFloatingChatBanner();
    final overlay = Overlay.maybeOf(context);
    if (overlay == null) return;

    final entry = OverlayEntry(
      builder: (ctx) {
        final isDark = Theme.of(ctx).brightness == Brightness.dark;
        final topPad = MediaQuery.of(ctx).padding.top + 8;
        return Positioned(
          top: topPad,
          left: 14,
          right: 14,
          child: Material(
            color: Colors.transparent,
            child: GestureDetector(
              onTap: () {
                _dismissFloatingChatBanner();
                onOpenChat();
              },
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                decoration: BoxDecoration(
                  color: isDark ? const Color(0xFF1F2430) : Colors.white,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(
                    color: GasTechColors.red.withValues(alpha: 0.45),
                    width: 1.2,
                  ),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.24),
                      blurRadius: 18,
                      offset: const Offset(0, 8),
                    ),
                  ],
                ),
                child: Row(
                  children: [
                    Container(
                      width: 40,
                      height: 40,
                      decoration: BoxDecoration(
                        color: GasTechColors.red.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(
                        Icons.support_agent_rounded,
                        color: GasTechColors.red,
                        size: 22,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Row(
                            children: [
                              const Expanded(
                                child: Text(
                                  'Pesan Baru dari Admin GasTech',
                                  style: TextStyle(
                                    fontSize: 13,
                                    fontWeight: FontWeight.w800,
                                  ),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              Text(
                                'Balas ›',
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w700,
                                  color: GasTechColors.red,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 2),
                          Text(
                            message.isNotEmpty
                                ? message
                                : 'Ketuk untuk membuka & membalas chat admin.',
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 12,
                              color: isDark ? Colors.white70 : Colors.black87,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 6),
                    InkWell(
                      onTap: _dismissFloatingChatBanner,
                      borderRadius: BorderRadius.circular(20),
                      child: Padding(
                        padding: const EdgeInsets.all(4),
                        child: Icon(
                          Icons.close,
                          size: 16,
                          color: isDark ? Colors.white54 : Colors.black45,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );

    _chatBannerEntry = entry;
    overlay.insert(entry);
    _chatBannerTimer = Timer(const Duration(seconds: 6), _dismissFloatingChatBanner);
  }

  @override
  void initState() {
    super.initState();
    _docRef = FirebaseFirestore.instance.collection('couriers').doc(widget.uid);
    _courierStream = _docRef.snapshots();
    _broadcastsStream = FirebaseFirestore.instance
        .collection('broadcasts')
        .where('audience', isEqualTo: 'COURIER')
        .where('active', isEqualTo: true)
        .snapshots();
    _chatStream = FirebaseFirestore.instance
        .collection('courierChats')
        .doc(widget.uid)
        .snapshots();
    _myOrdersStream = FirebaseFirestore.instance
        .collection('orders')
        .where('courierId', isEqualTo: widget.uid)
        .orderBy('createdAt', descending: true)
        .limit(10)
        .snapshots();
    _incomingOrdersStream = FirebaseFirestore.instance
        .collection('orders')
        .where('status', isEqualTo: 'SEARCHING')
        .where('courierId', isNull: true)
        .snapshots();
    _settingsStream = FirebaseFirestore.instance.collection('settings').doc('app').snapshots();
    _loadReadBroadcasts();
    _initDeviceHealthMonitors();
    _initFcmPush();
    // Listener global order masuk agar notif mengambang muncul di tab mana saja
    _incomingOrdersSub = _incomingOrdersStream.listen((snap) {
      if (!mounted || !_courierOnlineAndActive) return;
      final matching = snap.docs.where((d) {
        final veh = (d.data()['vehicleType'] ?? 'MOTOR').toString();
        return veh == _courierVehicleType;
      }).toList();
      if (matching.isEmpty) return;
      _triggerIncomingAlert(matching.map((d) => d.id).toList());
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      requestAllEssentialPermissions();
      AppUpdater.checkAndPrompt(context, silentIfLatest: true);
    });
  }

  Future<void> _checkInternet() async {
    try {
      final res = await InternetAddress.lookup('dns.google')
          .timeout(const Duration(seconds: 4));
      final ok = res.isNotEmpty && res.first.rawAddress.isNotEmpty;
      if (mounted && ok != _hasInternet) setState(() => _hasInternet = ok);
    } catch (_) {
      if (mounted && _hasInternet) setState(() => _hasInternet = false);
    }
  }

  void _initDeviceHealthMonitors() {
    Geolocator.isLocationServiceEnabled().then((enabled) {
      if (mounted && enabled != _gpsEnabled) setState(() => _gpsEnabled = enabled);
    }).catchError((_) {});
    try {
      _gpsServiceSub = Geolocator.getServiceStatusStream().listen((status) {
        final enabled = status == ServiceStatus.enabled;
        if (mounted && enabled != _gpsEnabled) setState(() => _gpsEnabled = enabled);
        if (!enabled) {
          // GPS dimatikan di HP -> langsung set offline agar Tracker akurat
          unawaited(_goOfflineNow());
        }
      });
    } catch (_) {}
    _checkInternet();
    _netTimer = Timer.periodic(const Duration(seconds: 25), (_) => _checkInternet());
  }

  Future<void> _showExitDialog() async {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final choice = await showDialog<String>(
      context: context,
      builder: (ctx) => Dialog(
        backgroundColor: isDark ? GasTechColors.darkCard : GasTechColors.white,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        insetPadding: const EdgeInsets.symmetric(horizontal: 28),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(22, 24, 22, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 56,
                height: 56,
                decoration: BoxDecoration(
                  color: GasTechColors.red.withValues(alpha: 0.12),
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  Icons.power_settings_new_rounded,
                  color: GasTechColors.red,
                  size: 30,
                ),
              ),
              const SizedBox(height: 14),
              const Text(
                'Keluar dari GasTech?',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 8),
              Text(
                'Aplikasi tetap berjalan di latar belakang agar GPS & orderan masuk tetap aktif. Pilih tindakan di bawah:',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 13,
                  height: 1.45,
                  color: isDark ? Colors.white70 : Colors.grey.shade700,
                ),
              ),
              const SizedBox(height: 20),
              SizedBox(
                width: double.infinity,
                height: 46,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: isDark ? Colors.white12 : GasTechColors.black,
                    foregroundColor: Colors.white,
                    elevation: 0,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  onPressed: () => Navigator.pop(ctx, 'background'),
                  icon: const Icon(Icons.layers_outlined, size: 18),
                  label: const Text('Jalan di Latar Belakang'),
                ),
              ),
              const SizedBox(height: 8),
              SizedBox(
                width: double.infinity,
                height: 46,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: GasTechColors.red,
                    foregroundColor: Colors.white,
                    elevation: 0,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  onPressed: () => Navigator.pop(ctx, 'exit'),
                  icon: const Icon(Icons.logout_rounded, size: 18),
                  label: const Text('Keluar Paksa'),
                ),
              ),
              const SizedBox(height: 8),
              SizedBox(
                width: double.infinity,
                height: 46,
                child: OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: isDark ? Colors.white70 : Colors.grey.shade800,
                    side: BorderSide(color: isDark ? Colors.white24 : Colors.grey.shade300),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                  ),
                  onPressed: () => Navigator.pop(ctx, 'cancel'),
                  child: const Text('Batal'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    if (choice == 'background') {
      await moveAppToBackground();
    } else if (choice == 'exit') {
      await _goOfflineNow();
      await SystemNavigator.pop();
      exit(0);
    }
  }

  Future<void> _loadReadBroadcasts() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getStringList('read_broadcast_ids') ?? [];
    if (mounted) setState(() => _readBroadcastIds = saved.toSet());
  }

  Future<void> _markBroadcastRead(String id) async {
    if (_readBroadcastIds.contains(id)) return;
    final next = {..._readBroadcastIds, id};
    setState(() => _readBroadcastIds = next);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setStringList('read_broadcast_ids', next.toList());
  }

  Future<void> _markAllBroadcastsRead(List<CourierBroadcastItem> items) async {
    final next = {..._readBroadcastIds, ...items.map((e) => e.id)};
    setState(() => _readBroadcastIds = next);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setStringList('read_broadcast_ids', next.toList());
  }

  void _triggerBroadcastAlert(List<CourierBroadcastItem> items) {
    CourierBroadcastItem? newest;
    for (final b in items) {
      if (!_readBroadcastIds.contains(b.id) && _alertedBroadcastIds.add(b.id)) {
        newest ??= b;
      }
    }
    if (newest != null) {
      SystemSound.play(SystemSoundType.alert);
      HapticFeedback.mediumImpact();
      LocalNotifService.showBroadcastAlert(
        id: newest.id,
        title: '📢 ${newest.title}',
        body: newest.message,
      );
    }
  }

  @override
  void dispose() {
    _dismissFloatingChatBanner();
    _dismissFloatingOrderBanner();
    LocalNotifService.onTapPayload = null;
    _incomingOrdersSub?.cancel();
    _fcmRefreshSub?.cancel();
    _fcmFgSub?.cancel();
    _fcmOpenSub?.cancel();
    _gpsSub?.cancel();
    _gpsServiceSub?.cancel();
    _netTimer?.cancel();
    _heartbeatTimer?.cancel();
    super.dispose();
  }

  Future<void> _goOfflineNow() async {
    _stopGpsStream();
    try {
      await _docRef.update({
        'isOnline': false,
        'lastSeenAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });
    } catch (_) {}
  }

  Future<void> _startGpsStream(DocumentReference<Map<String, dynamic>> docRef) async {
    if (_gpsSub != null) return;
    try {
      final enabled = await Geolocator.isLocationServiceEnabled();
      if (!enabled) return;
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) return;

      final current = await Geolocator.getCurrentPosition();
      await docRef.update({
        'lastLat': current.latitude,
        'lastLng': current.longitude,
        'lastSeenAt': FieldValue.serverTimestamp(),
      });

      // Heartbeat 30 detik agar lastSeenAt tetap segar meski kurir sedang diam/parkir
      _heartbeatTimer?.cancel();
      _heartbeatTimer = Timer.periodic(const Duration(seconds: 30), (_) async {
        if (!_gpsEnabled) return;
        try {
          await docRef.update({'lastSeenAt': FieldValue.serverTimestamp()});
        } catch (_) {}
      });

      final LocationSettings locationSettings = defaultTargetPlatform == TargetPlatform.android
          ? AndroidSettings(
              accuracy: LocationAccuracy.high,
              distanceFilter: 5,
              intervalDuration: const Duration(seconds: 4),
              foregroundNotificationConfig: const ForegroundNotificationConfig(
                notificationTitle: 'GasTech Kurir Aktif',
                notificationText: 'GPS & pencarian order berjalan di latar belakang',
                enableWakeLock: true,
              ),
            )
          : const LocationSettings(
              accuracy: LocationAccuracy.high,
              distanceFilter: 5,
            );

      _gpsSub = Geolocator.getPositionStream(
        locationSettings: locationSettings,
      ).listen((pos) async {
        await docRef.update({
          'lastLat': pos.latitude,
          'lastLng': pos.longitude,
          'lastSeenAt': FieldValue.serverTimestamp(),
        });
        // Mirror posisi kurir ke publicTracking untuk order yang sedang aktif
        try {
          final activeSnap = await FirebaseFirestore.instance
              .collection('orders')
              .where('courierId', isEqualTo: widget.uid)
              .orderBy('createdAt', descending: true)
              .limit(3)
              .get();
          for (final d in activeSnap.docs) {
            final o = d.data();
            final st = (o['status'] ?? '').toString();
            if (st != 'COMPLETED' && st != 'CANCELLED') {
              await syncPublicTracking(
                code: (o['code'] ?? '').toString(),
                status: st,
                serviceType: (o['serviceType'] ?? 'RIDE').toString(),
                areaName: (o['areaName'] ?? 'Pulau Nunukan').toString(),
                courierName: o['courierName']?.toString(),
                courierLat: pos.latitude,
                courierLng: pos.longitude,
              );
              break;
            }
          }
        } catch (_) {}
      });
    } catch (_) {}
  }

  void _stopGpsStream() {
    _gpsSub?.cancel();
    _gpsSub = null;
    _heartbeatTimer?.cancel();
    _heartbeatTimer = null;
  }

  void _triggerIncomingAlert(List<String> incomingIds) {
    String? newestId;
    for (final id in incomingIds) {
      if (_alertedOrderIds.add(id)) newestId ??= id;
    }
    if (newestId != null) {
      final body =
          'Ada ${incomingIds.length} orderan menunggu kurir. Ketuk untuk segera terima order!';
      SystemSound.play(SystemSoundType.alert);
      HapticFeedback.heavyImpact();
      LocalNotifService.showOrderAlert(
        orderCode: newestId,
        title: '🛵 Orderan Baru Masuk!',
        body: body,
      );
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _showFloatingOrderBanner('🛵 Orderan Baru Masuk!', body);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final docRef = _docRef;

    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      stream: _courierStream,
      builder: (context, snap) {
        final data = snap.data?.data();
        final areaId = data?['areaId']?.toString();

        return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: _broadcastsStream,
          builder: (context, bSnap) {
            final broadcastItems = CourierBroadcastItem.filterForCourier(
              bSnap.data?.docs ?? [],
              uid: widget.uid,
              areaId: areaId,
            );
            final unreadBroadcasts =
                broadcastItems.where((b) => !_readBroadcastIds.contains(b.id)).toList();
            if (unreadBroadcasts.isNotEmpty) {
              _triggerBroadcastAlert(unreadBroadcasts);
            }

            void openNotifications() {
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => StatefulBuilder(
                    builder: (ctx, setModalState) => NotificationsScreen(
                      items: broadcastItems,
                      readIds: _readBroadcastIds,
                      onMarkRead: (id) async {
                        await _markBroadcastRead(id);
                        setModalState(() {});
                      },
                      onMarkAllRead: () async {
                        await _markAllBroadcastsRead(broadcastItems);
                        setModalState(() {});
                      },
                    ),
                  ),
                ),
              );
            }

            return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
              stream: _chatStream,
              builder: (context, chatSnap) {
                final chatData = chatSnap.data?.data();
                final chatUnread = ((chatData?['unreadByCourier'] ?? 0) as num).toInt();
                final lastMsg = (chatData?['lastMessage'] ?? '').toString();
                final lastRole = (chatData?['lastSenderRole'] ?? '').toString();

                void openAdminChat() {
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => CourierChatScreen(
                        uid: widget.uid,
                        courierName: (data?['name'] ?? 'Kurir').toString(),
                        courierPhotoUrl: data?['photoUrl']?.toString(),
                      ),
                    ),
                  );
                }

                _openAdminChatCallback = openAdminChat;
                LocalNotifService.onTapPayload = (payload) {
                  if (!mounted) return;
                  if (payload == 'admin_chat') {
                    openAdminChat();
                  } else if (payload == 'new_order') {
                    _goToHomeOrdersTab();
                  }
                };

                if (chatUnread > 0 &&
                    lastRole == 'ADMIN' &&
                    (chatUnread > _lastChatUnread || lastMsg != _lastChatText)) {
                  _lastChatUnread = chatUnread;
                  _lastChatText = lastMsg;
                  SystemSound.play(SystemSoundType.alert);
                  HapticFeedback.mediumImpact();
                  LocalNotifService.showChatAlert(
                    title: '💬 Pesan Baru dari Admin GasTech',
                    body: lastMsg.isNotEmpty ? lastMsg : 'Buka aplikasi untuk membalas pesan admin.',
                  );
                  WidgetsBinding.instance.addPostFrameCallback((_) {
                    _showFloatingAdminChatBanner(lastMsg, openAdminChat);
                  });
                } else if (chatUnread == 0) {
                  _lastChatUnread = 0;
                }

                Widget bodyWidget;
                if (snap.connectionState == ConnectionState.waiting && !snap.hasData) {
                  bodyWidget = const Center(child: CircularProgressIndicator());
                } else if (data == null) {
                  bodyWidget = const Center(
                    child: Padding(
                      padding: EdgeInsets.all(24),
                      child: Text('Profil kurir belum ditemukan. Hubungi admin GasTech.'),
                    ),
                  );
                } else {
                  final isOnline = data['isOnline'] == true && data['status'] == 'ACTIVE';
                  _courierOnlineAndActive = isOnline;
                  _courierVehicleType = (data['vehicleType'] ?? 'MOTOR').toString();
                  if (isOnline) {
                    _startGpsStream(docRef);
                  } else {
                    _stopGpsStream();
                  }

                  if (_tabIndex == 0) {
                    bodyWidget = StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
                      stream: _settingsStream,
                      builder: (context, sSnap) {
                        final sData = sSnap.data?.data();
                        final rawMinBal = ((sData?['courierMinBalance'] ?? -20000) as num).round();
                        final minBal = rawMinBal > 0 ? -rawMinBal : rawMinBal;
                        final adminQris = (sData?['qrisImageUrl'] ?? '').toString();
                        return _OrdersTab(
                          uid: widget.uid,
                          profile: data,
                          docRef: docRef,
                          myOrdersStream: _myOrdersStream,
                          incomingOrdersStream: _incomingOrdersStream,
                          courierMinBalance: minBal,
                          adminQrisUrl: adminQris,
                          onIncomingIds: _triggerIncomingAlert,
                          onOpenProfile: () => setState(() => _tabIndex = 4),
                          onOpenWallet: () => setState(() => _tabIndex = 2),
                          latestUnreadBroadcast:
                              unreadBroadcasts.isNotEmpty ? unreadBroadcasts.first : null,
                          unreadBroadcastCount: unreadBroadcasts.length,
                          onOpenNotifications: openNotifications,
                        );
                      },
                    );
                  } else if (_tabIndex == 1) {
                    bodyWidget = _OrderListTab(
                      uid: widget.uid,
                      courierName: (data['name'] ?? 'Kurir').toString(),
                    );
                  } else if (_tabIndex == 2) {
                    bodyWidget = StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
                      stream: _settingsStream,
                      builder: (context, sSnap) {
                        final sData = sSnap.data?.data();
                        final rawMinBal = ((sData?['courierMinBalance'] ?? -20000) as num).round();
                        final minBal = rawMinBal > 0 ? -rawMinBal : rawMinBal;
                        return _WalletTab(
                          uid: widget.uid,
                          profile: data,
                          courierMinBalance: minBal,
                        );
                      },
                    );
                  } else if (_tabIndex == 3) {
                    bodyWidget = PromoTab(profile: data);
                  } else {
                    bodyWidget = ProfileTab(
                      uid: widget.uid,
                      profile: data,
                      docRef: docRef,
                      onToggleTheme: toggleDarkMode,
                      onLogout: () async {
                        await _goOfflineNow();
                        await FirebaseAuth.instance.signOut();
                      },
                      onOpenAdminChat: openAdminChat,
                      onOpenNotifications: openNotifications,
                      unreadChatCount: chatUnread,
                      unreadBroadcastCount: unreadBroadcasts.length,
                    );
                  }
                }

                final profileBadgeCount = chatUnread + unreadBroadcasts.length;

                return PopScope(
                  canPop: false,
                  onPopInvokedWithResult: (didPop, _) {
                    if (!didPop) _showExitDialog();
                  },
                  child: Scaffold(
                    appBar: AppBar(
                      title: Row(
                        children: [
                          ClipRRect(
                            borderRadius: BorderRadius.circular(8),
                            child: Image.asset(
                              'assets/logo.jpg',
                              width: 30,
                              height: 30,
                              fit: BoxFit.cover,
                            ),
                          ),
                          const SizedBox(width: 10),
                          const Expanded(
                            child: Text(
                              'GasTech Kurir Nunukan',
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
                            ),
                          ),
                        ],
                      ),
                    ),
              body: Column(
                children: [
                  if (!_hasInternet)
                    Container(
                      width: double.infinity,
                      color: Colors.red.shade900,
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                      child: const Row(
                        children: [
                          Icon(Icons.wifi_off, color: Colors.white, size: 16),
                          SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              'Koneksi internet terputus — memeriksa sinyal...',
                              style: TextStyle(
                                color: Colors.white,
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  if (!_gpsEnabled)
                    Container(
                      width: double.infinity,
                      color: Colors.orange.shade900,
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                      child: Row(
                        children: [
                          const Icon(Icons.location_off, color: Colors.white, size: 16),
                          const SizedBox(width: 8),
                          const Expanded(
                            child: Text(
                              'GPS mati! Nyalakan agar lokasi terbaca di peta.',
                              style: TextStyle(
                                color: Colors.white,
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          TextButton(
                            onPressed: () => Geolocator.openLocationSettings(),
                            style: TextButton.styleFrom(
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                              minimumSize: Size.zero,
                              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            ),
                            child: const Text(
                              'Nyalakan',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.bold,
                                decoration: TextDecoration.underline,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  Expanded(child: bodyWidget),
                ],
              ),
              bottomNavigationBar: Builder(
                builder: (navCtx) {
                  final isDark = Theme.of(navCtx).brightness == Brightness.dark;
                  const navItems = [
                    (
                      icon: Icons.home_outlined,
                      activeIcon: Icons.home_rounded,
                      label: 'Beranda',
                    ),
                    (
                      icon: Icons.receipt_long_outlined,
                      activeIcon: Icons.receipt_long_rounded,
                      label: 'Orderan',
                    ),
                    (
                      icon: Icons.account_balance_wallet_outlined,
                      activeIcon: Icons.account_balance_wallet_rounded,
                      label: 'Dompet',
                    ),
                    (
                      icon: Icons.campaign_outlined,
                      activeIcon: Icons.campaign_rounded,
                      label: 'Promosi',
                    ),
                    (
                      icon: Icons.person_outline_rounded,
                      activeIcon: Icons.person_rounded,
                      label: 'Profil',
                    ),
                  ];

                  return SafeArea(
                    top: false,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(14, 6, 14, 10),
                      child: Container(
                        height: 64,
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 5),
                        decoration: BoxDecoration(
                          color: isDark ? GasTechColors.darkCard : GasTechColors.white,
                          borderRadius: BorderRadius.circular(32),
                          border: Border.all(
                            color: isDark
                                ? Colors.white.withValues(alpha: 0.08)
                                : Colors.black.withValues(alpha: 0.06),
                          ),
                          boxShadow: [
                            BoxShadow(
                              color: Colors.black.withValues(alpha: isDark ? 0.35 : 0.10),
                              blurRadius: 18,
                              offset: const Offset(0, 6),
                            ),
                          ],
                        ),
                        child: Row(
                          children: List.generate(navItems.length, (i) {
                            final item = navItems[i];
                            final selected = _tabIndex == i;
                            final inactiveColor =
                                isDark ? Colors.grey.shade400 : Colors.grey.shade600;
                            final iconColor = selected ? GasTechColors.red : inactiveColor;

                            Widget iconWidget = Icon(
                              selected ? item.activeIcon : item.icon,
                              size: 22,
                              color: iconColor,
                            );

                            if (i == 4 && profileBadgeCount > 0) {
                              iconWidget = Stack(
                                clipBehavior: Clip.none,
                                children: [
                                  iconWidget,
                                  Positioned(
                                    right: -7,
                                    top: -4,
                                    child: Container(
                                      padding: const EdgeInsets.symmetric(
                                          horizontal: 4, vertical: 1),
                                      decoration: BoxDecoration(
                                        color: GasTechColors.red,
                                        borderRadius: BorderRadius.circular(10),
                                      ),
                                      constraints:
                                          const BoxConstraints(minWidth: 15, minHeight: 15),
                                      child: Text(
                                        profileBadgeCount > 9
                                            ? '9+'
                                            : '$profileBadgeCount',
                                        textAlign: TextAlign.center,
                                        style: const TextStyle(
                                          color: Colors.white,
                                          fontSize: 9,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ),
                                  ),
                                ],
                              );
                            }

                            return Expanded(
                              child: GestureDetector(
                                behavior: HitTestBehavior.opaque,
                                onTap: () => setState(() => _tabIndex = i),
                                child: AnimatedContainer(
                                  duration: const Duration(milliseconds: 220),
                                  curve: Curves.easeOutCubic,
                                  height: double.infinity,
                                  decoration: BoxDecoration(
                                    color: selected
                                        ? GasTechColors.red
                                            .withValues(alpha: isDark ? 0.22 : 0.12)
                                        : Colors.transparent,
                                    borderRadius: BorderRadius.circular(26),
                                  ),
                                  child: Column(
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    children: [
                                      iconWidget,
                                      const SizedBox(height: 2),
                                      Text(
                                        item.label,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          fontSize: 10.5,
                                          fontWeight: selected
                                              ? FontWeight.w700
                                              : FontWeight.w500,
                                          color: iconColor,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            );
                          }),
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
            );
              },
            );
          },
        );
      },
    );
  }
}

Widget _buildAdminQrisImage({String url = '', double height = 220}) {
  final Widget img = url.startsWith('http')
      ? Image.network(
          url,
          width: height,
          height: height,
          fit: BoxFit.contain,
          errorBuilder: (_, __, ___) => Image.asset(
            'assets/qris-admin.jpg',
            width: height,
            height: height,
            fit: BoxFit.contain,
          ),
        )
      : Image.asset(
          'assets/qris-admin.jpg',
          width: height,
          height: height,
          fit: BoxFit.contain,
        );

  return Container(
    padding: const EdgeInsets.all(10),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(18),
      border: Border.all(color: GasTechColors.red.withValues(alpha: 0.25), width: 1.5),
      boxShadow: [
        BoxShadow(
          color: Colors.black.withValues(alpha: 0.16),
          blurRadius: 16,
          offset: const Offset(0, 6),
        ),
      ],
    ),
    child: ClipRRect(
      borderRadius: BorderRadius.circular(10),
      child: img,
    ),
  );
}

void showAdminCommissionQrisDialog(BuildContext context, {String adminQrisUrl = ''}) {
  final isDark = Theme.of(context).brightness == Brightness.dark;
  showDialog<void>(
    context: context,
    builder: (ctx) => Dialog(
      backgroundColor: isDark ? GasTechColors.darkCard : GasTechColors.white,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
      insetPadding: const EdgeInsets.symmetric(horizontal: 26),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 16),
            decoration: const BoxDecoration(
              gradient: LinearGradient(
                colors: [GasTechColors.red, GasTechColors.redDark],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
              borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
            ),
            child: Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(10),
                  child: Image.asset('assets/logo.jpg', width: 38, height: 38, fit: BoxFit.cover),
                ),
                const SizedBox(width: 12),
                const Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'QRIS GasTech',
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 17,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      Text(
                        'Setor Komisi & Top-Up Deposit',
                        style: TextStyle(color: Colors.white70, fontSize: 11),
                      ),
                    ],
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: Colors.white.withValues(alpha: 0.18),
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: const Text(
                    'QRIS',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 10,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.8,
                    ),
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text(
                  'GasTech Kurir Nunukan',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 2),
                Text(
                  'NMID: ID1026674333210',
                  style: TextStyle(
                    fontSize: 11,
                    letterSpacing: 0.4,
                    color: isDark ? Colors.white60 : Colors.grey.shade600,
                  ),
                ),
                const SizedBox(height: 16),
                _buildAdminQrisImage(url: adminQrisUrl, height: 215),
                const SizedBox(height: 14),
                Text(
                  'Scan dari m-Banking atau e-Wallet mana saja, lalu konfirmasi lewat Chat Admin agar saldo segera diperbarui.',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 12,
                    height: 1.4,
                    color: isDark ? Colors.white70 : Colors.grey.shade700,
                  ),
                ),
                const SizedBox(height: 18),
                SizedBox(
                  width: double.infinity,
                  height: 46,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: isDark ? Colors.white12 : GasTechColors.black,
                      foregroundColor: Colors.white,
                      elevation: 0,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    onPressed: () => Navigator.pop(ctx),
                    child: const Text('Tutup'),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}

class _OrdersTab extends StatelessWidget {
  const _OrdersTab({
    required this.uid,
    required this.profile,
    required this.docRef,
    required this.myOrdersStream,
    required this.incomingOrdersStream,
    required this.courierMinBalance,
    required this.adminQrisUrl,
    required this.onIncomingIds,
    required this.onOpenProfile,
    required this.onOpenWallet,
    required this.latestUnreadBroadcast,
    required this.unreadBroadcastCount,
    required this.onOpenNotifications,
  });

  final String uid;
  final Map<String, dynamic> profile;
  final DocumentReference<Map<String, dynamic>> docRef;
  final Stream<QuerySnapshot<Map<String, dynamic>>> myOrdersStream;
  final Stream<QuerySnapshot<Map<String, dynamic>>> incomingOrdersStream;
  final int courierMinBalance;
  final String adminQrisUrl;
  final void Function(List<String>) onIncomingIds;
  final VoidCallback onOpenProfile;
  final VoidCallback onOpenWallet;
  final CourierBroadcastItem? latestUnreadBroadcast;
  final int unreadBroadcastCount;
  final VoidCallback onOpenNotifications;

  Future<void> _claimOrder(BuildContext context, String orderId, Map<String, dynamic> order) async {
    final messenger = ScaffoldMessenger.of(context);
    final balance = ((profile['balance'] ?? 0) as num).round();
    if (balance < courierMinBalance) {
      final shortfall = courierMinBalance - balance;
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            'Saldo ${formatRp(balance)} melewati batas minus (${formatRp(courierMinBalance)}). Kurang top-up minimal ${formatRp(shortfall)} lagi agar bisa menerima order.',
          ),
        ),
      );
      return;
    }
    final courierName = (profile['name'] ?? 'Kurir').toString();
    try {
      // Validasi 1 kurir = 1 order aktif: tolak klaim jika kurir masih punya order belum selesai
      final myActiveSnap = await FirebaseFirestore.instance
          .collection('orders')
          .where('courierId', isEqualTo: uid)
          .limit(10)
          .get();
      final stillBusy = myActiveSnap.docs.any((d) {
        final st = d.data()['status'];
        return st != 'COMPLETED' && st != 'CANCELLED';
      });
      if (stillBusy) {
        messenger.showSnackBar(
          const SnackBar(
            content: Text('Selesaikan order aktif Anda terlebih dahulu sebelum mengambil order baru.'),
          ),
        );
        return;
      }

      await FirebaseFirestore.instance.runTransaction((tx) async {
        final ref = FirebaseFirestore.instance.collection('orders').doc(orderId);
        final snap = await tx.get(ref);
        if (!snap.exists) throw Exception('Order tidak ditemukan');
        final d = snap.data()!;
        if (d['status'] != 'SEARCHING' || d['courierId'] != null) {
          throw Exception('Order sudah diambil kurir lain');
        }
        tx.update(ref, {
          'courierId': uid,
          'courierName': courierName,
          'status': 'ACCEPTED',
          'updatedAt': FieldValue.serverTimestamp(),
        });
      });
      await syncPublicTracking(
        code: (order['code'] ?? '').toString(),
        status: 'ACCEPTED',
        serviceType: (order['serviceType'] ?? 'RIDE').toString(),
        areaName: (order['areaName'] ?? 'Pulau Nunukan').toString(),
        courierId: uid,
        courierName: courierName,
        courierPlate: profile['plate']?.toString(),
        courierPhotoUrl: profile['photoUrl']?.toString(),
      );
      // Kirim notifikasi WA otomatis ke customer bahwa kurir sudah ditemukan
      unawaited(sendOrderEventWa(orderId, 'order-accepted'));
      messenger.showSnackBar(
        const SnackBar(content: Text('Order diterima! Notif kurir dikirim otomatis ke WA pelanggan.')),
      );
    } catch (e) {
      messenger.showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    }
  }

  void _showAdminTopupQris(BuildContext context) {
    showAdminCommissionQrisDialog(context, adminQrisUrl: adminQrisUrl);
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final isOnline = profile['isOnline'] == true;
    final active = profile['status'] == 'ACTIVE';
    final balance = ((profile['balance'] ?? 0) as num).round();
    final isBalanceBlocked = balance < courierMinBalance;
    final courierName = (profile['name'] ?? 'Kurir').toString();
    final photoUrl = (profile['photoUrl'] ?? '').toString();
    final courierQrisUrl = (profile['qrisImageUrl'] ?? '').toString();
    final vehicleName = (profile['vehicleName'] ?? '').toString().trim();
    final effectiveOnline = isOnline && active && !isBalanceBlocked;

    return ListView(
      padding: EdgeInsets.zero,
      children: [
        // Hero Header Melengkung Merah ala Nujek Driver
        Stack(
          clipBehavior: Clip.none,
          children: [
            Container(
              width: double.infinity,
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 68),
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: isDark
                      ? [GasTechColors.redDark, const Color(0xFF6B0F26)]
                      : [GasTechColors.red, const Color(0xFFB71C1C)],
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                ),
                borderRadius: const BorderRadius.vertical(bottom: Radius.circular(28)),
              ),
              child: Row(
                children: [
                  GestureDetector(
                    onTap: onOpenProfile,
                    child: Container(
                      padding: const EdgeInsets.all(2.5),
                      decoration: const BoxDecoration(
                        color: Colors.white,
                        shape: BoxShape.circle,
                      ),
                      child: Builder(
                        builder: (_) {
                          final avatar = courierAvatarProvider(photoUrl);
                          return CircleAvatar(
                            radius: 25,
                            backgroundColor: GasTechColors.redSoft,
                            backgroundImage: avatar,
                            child: avatar == null
                                ? const Icon(Icons.person, color: GasTechColors.red)
                                : null,
                          );
                        },
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: GestureDetector(
                      onTap: onOpenProfile,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Halo, $courierName',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 17,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                decoration: BoxDecoration(
                                  color: Colors.white.withValues(alpha: 0.2),
                                  borderRadius: BorderRadius.circular(20),
                                ),
                                child: Text(
                                  '${profile['vehicleType'] == 'CAR' ? '🚗 Mobil' : '🛵 Motor'}'
                                  '${vehicleName.isNotEmpty ? ' • $vehicleName' : ''}'
                                  ' • ${profile['plate'] ?? '-'}',
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 11,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),

            // Kartu Floating Status Online & Saldo (Gaya Nujek)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 76, 16, 0),
              child: Card(
                elevation: 4,
                shadowColor: Colors.black.withValues(alpha: 0.12),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    children: [
                      // Bar Status Online / Offline Besar (Thumb-friendly)
                      AnimatedContainer(
                        duration: const Duration(milliseconds: 220),
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                        decoration: BoxDecoration(
                          color: effectiveOnline
                              ? GasTechColors.green
                              : (isDark ? Colors.grey.shade800 : Colors.grey.shade200),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: Row(
                          children: [
                            Container(
                              width: 10,
                              height: 10,
                              decoration: BoxDecoration(
                                color: effectiveOnline ? Colors.white : Colors.grey.shade500,
                                shape: BoxShape.circle,
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    effectiveOnline ? 'ANDA SEDANG ONLINE' : 'ANDA SEDANG OFFLINE',
                                    style: TextStyle(
                                      color: effectiveOnline
                                          ? Colors.white
                                          : (isDark ? Colors.white70 : Colors.black87),
                                      fontSize: 13,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                  Text(
                                    effectiveOnline
                                        ? 'GPS Aktif • Siap menerima order masuk'
                                        : 'Aktifkan saklar untuk mulai menerima order',
                                    style: TextStyle(
                                      color: effectiveOnline
                                          ? Colors.white.withValues(alpha: 0.88)
                                          : (isDark ? Colors.white54 : Colors.black54),
                                      fontSize: 11,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            Switch(
                              value: isOnline && !isBalanceBlocked,
                              activeColor: Colors.white,
                              activeTrackColor: Colors.white.withValues(alpha: 0.35),
                              onChanged: (val) async {
                                final messenger = ScaffoldMessenger.of(context);
                                if (!active) {
                                  messenger.showSnackBar(
                                    const SnackBar(
                                      content: Text('Akun kurir sedang nonaktif. Hubungi admin GasTech.'),
                                    ),
                                  );
                                  return;
                                }
                                if (val && isBalanceBlocked) {
                                  final shortfall = courierMinBalance - balance;
                                  messenger.showSnackBar(
                                    SnackBar(
                                      content: Text(
                                        'Saldo ${formatRp(balance)} di bawah batas ${formatRp(courierMinBalance)}. Kurang top-up minimal ${formatRp(shortfall)} lagi.',
                                      ),
                                    ),
                                  );
                                  return;
                                }
                                try {
                                  await docRef.update({
                                    'isOnline': val,
                                    'lastSeenAt': FieldValue.serverTimestamp(),
                                    'updatedAt': FieldValue.serverTimestamp(),
                                  });
                                } catch (e) {
                                  messenger.showSnackBar(
                                    SnackBar(
                                      content: Text('Gagal mengubah status online: $e'),
                                    ),
                                  );
                                }
                              },
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                      // Bar Saldo Dompet + Quick Actions (+ Setor QRIS & Dompet)
                      Row(
                        children: [
                          Container(
                            width: 40,
                            height: 40,
                            decoration: BoxDecoration(
                              color: GasTechColors.red.withValues(alpha: 0.1),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: const Icon(
                              Icons.account_balance_wallet_rounded,
                              color: GasTechColors.red,
                              size: 22,
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Saldo Dompet',
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: isDark ? Colors.white60 : Colors.grey.shade600,
                                  ),
                                ),
                                Text(
                                  formatRp(balance),
                                  style: TextStyle(
                                    fontSize: 19,
                                    fontWeight: FontWeight.w800,
                                    color: balance < 0 ? GasTechColors.red : null,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          OutlinedButton.icon(
                            onPressed: () => _showAdminTopupQris(context),
                            style: OutlinedButton.styleFrom(
                              foregroundColor: GasTechColors.green,
                              side: const BorderSide(color: GasTechColors.green),
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              minimumSize: Size.zero,
                              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            ),
                            icon: const Icon(Icons.qr_code_2, size: 15),
                            label: const Text('Setor', style: TextStyle(fontSize: 11)),
                          ),
                          const SizedBox(width: 6),
                          OutlinedButton(
                            onPressed: onOpenWallet,
                            style: OutlinedButton.styleFrom(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              minimumSize: Size.zero,
                              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            ),
                            child: const Text('Riwayat', style: TextStyle(fontSize: 11)),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),

        // Konten Beranda di bawah kartu floating
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
        if (latestUnreadBroadcast != null) ...[
          Card(
            color: GasTechColors.red.withValues(alpha: 0.08),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
              side: BorderSide(color: GasTechColors.red.withValues(alpha: 0.45)),
            ),
            margin: const EdgeInsets.only(bottom: 10),
            child: InkWell(
              borderRadius: BorderRadius.circular(14),
              onTap: onOpenNotifications,
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Row(
                  children: [
                    const Icon(Icons.campaign, color: GasTechColors.red),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            latestUnreadBroadcast!.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            latestUnreadBroadcast!.message,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 12),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      decoration: BoxDecoration(
                        color: GasTechColors.red,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(
                        unreadBroadcastCount > 1 ? '+$unreadBroadcastCount Baru' : 'Baca',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 11,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
        if (isBalanceBlocked) ...[
          Card(
            color: GasTechColors.red.withValues(alpha: 0.1),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
              side: const BorderSide(color: GasTechColors.red, width: 1.4),
            ),
            margin: const EdgeInsets.only(bottom: 12),
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Row(
                    children: [
                      Icon(Icons.lock_outline, color: GasTechColors.red, size: 18),
                      SizedBox(width: 6),
                      Text(
                        'Batas Saldo Minus Tercapai',
                        style: TextStyle(fontWeight: FontWeight.bold, color: GasTechColors.red),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Saldo Anda ${formatRp(balance)} (batas ${formatRp(courierMinBalance)}). '
                    'Kurang top-up minimal ${formatRp(courierMinBalance - balance)} lagi agar akun bisa ONLINE & menerima order kembali '
                    '(total komisi terutang: ${formatRp(-balance)}).',
                    style: const TextStyle(fontSize: 12),
                  ),
                  const SizedBox(height: 10),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      onPressed: () => _showAdminTopupQris(context),
                      icon: const Icon(Icons.qr_code_2, color: GasTechColors.red),
                      label: const Text('Lihat QRIS Admin (Setor Komisi)'),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],

        StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: myOrdersStream,
          builder: (context, orderSnap) {
            if (orderSnap.connectionState == ConnectionState.waiting && !orderSnap.hasData) {
              return const Center(child: CircularProgressIndicator());
            }
            final docs = orderSnap.data?.docs ?? [];
            final now = DateTime.now();
            var todayCount = 0;
            var todayNet = 0;
            for (final d in docs) {
              final od = d.data();
              if (od['status'] == 'COMPLETED') {
                final ts = (od['completedAt'] ?? od['createdAt']) as Timestamp?;
                if (ts != null) {
                  final dt = ts.toDate();
                  if (dt.year == now.year && dt.month == now.month && dt.day == now.day) {
                    todayCount += 1;
                    todayNet += ((od['courierNet'] ?? od['fare'] ?? 0) as num).round();
                  }
                }
              }
            }
            final activeDocs = docs.where((d) {
              final st = d.data()['status'];
              return st != 'COMPLETED' && st != 'CANCELLED';
            }).toList();
            final hasActiveOrder = activeDocs.isNotEmpty;
            final myVehicleType = (profile['vehicleType'] ?? 'MOTOR').toString();

            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (isOnline && active && !isBalanceBlocked && !hasActiveOrder) ...[
                  StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                    stream: incomingOrdersStream,
                    builder: (context, snap) {
                      final allIncoming = snap.data?.docs ?? [];
                      final incoming = allIncoming.where((d) {
                        final veh = (d.data()['vehicleType'] ?? 'MOTOR').toString();
                        return veh == myVehicleType;
                      }).toList();
                      if (incoming.isEmpty) return const SizedBox.shrink();
                      onIncomingIds(incoming.map((d) => d.id).toList());
                      return Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              const Icon(Icons.notifications_active,
                                  color: GasTechColors.red, size: 20),
                              const SizedBox(width: 6),
                              Text(
                                'Orderan Masuk (${incoming.length})',
                                style: const TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.bold,
                                  color: GasTechColors.red,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          ...incoming.map((doc) {
                            final o = doc.data();
                            return Card(
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12),
                                side: const BorderSide(color: GasTechColors.red, width: 1.8),
                              ),
                              margin: const EdgeInsets.only(bottom: 10),
                              child: Padding(
                                padding: const EdgeInsets.all(14),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        Text(
                                          '${o['code'] ?? '-'} • ${serviceDisplayName(o)}',
                                          style: const TextStyle(fontWeight: FontWeight.bold),
                                        ),
                                        Text(
                                          'Rp${o['fare'] ?? 0}',
                                          style: const TextStyle(
                                            fontWeight: FontWeight.w800,
                                            color: GasTechColors.red,
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 6),
                                    Text(
                                        'Pelanggan: ${o['customerName'] ?? '-'} (${maskWa((o['customerWa'] ?? '').toString())})'),
                                    if ((o['note'] ?? '').toString().isNotEmpty) ...[
                                      const SizedBox(height: 4),
                                      Text(
                                        'Pesan WA: ${o['note']}',
                                        style: const TextStyle(
                                            fontSize: 13, fontStyle: FontStyle.italic),
                                      ),
                                    ],
                                    const SizedBox(height: 6),
                                    Text(
                                        '${pickupLabelFor(o['serviceType']?.toString())}: ${o['pickupAddress'] ?? '-'}',
                                        style: const TextStyle(fontSize: 12)),
                                    Text(
                                        '${dropoffLabelFor(o['serviceType']?.toString())}: ${o['dropoffAddress'] ?? '-'}',
                                        style: const TextStyle(fontSize: 12)),
                                    const SizedBox(height: 10),
                                    ElevatedButton(
                                      onPressed: () => _claimOrder(context, doc.id, o),
                                      child: const Text('TERIMA ORDER'),
                                    ),
                                  ],
                                ),
                              ),
                            );
                          }),
                          const SizedBox(height: 12),
                        ],
                      );
                    },
                  ),
                ] else if (hasActiveOrder) ...[
                  Container(
                    margin: const EdgeInsets.only(bottom: 12),
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                    decoration: BoxDecoration(
                      color: Colors.amber.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: Colors.amber.shade700.withValues(alpha: 0.45)),
                    ),
                    child: const Row(
                      children: [
                        Icon(Icons.delivery_dining, size: 18, color: Colors.amber),
                        SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'Sedang mengantar order — selesaikan dulu untuk menerima orderan baru.',
                            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
                const Text('Order Aktif Saya',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: Card(
                        margin: const EdgeInsets.only(bottom: 12),
                        child: Padding(
                          padding: const EdgeInsets.all(12),
                          child: Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.all(8),
                                decoration: BoxDecoration(
                                  color: GasTechColors.red.withValues(alpha: 0.1),
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: const Icon(Icons.check_circle_outline,
                                    color: GasTechColors.red, size: 20),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Text('Order Hari Ini',
                                        style: TextStyle(fontSize: 11, color: Colors.grey)),
                                    Text(
                                      '$todayCount selesai',
                                      style: const TextStyle(
                                          fontSize: 14, fontWeight: FontWeight.w800),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Card(
                        margin: const EdgeInsets.only(bottom: 12),
                        child: Padding(
                          padding: const EdgeInsets.all(12),
                          child: Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.all(8),
                                decoration: BoxDecoration(
                                  color: GasTechColors.green.withValues(alpha: 0.12),
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: const Icon(Icons.payments_outlined,
                                    color: GasTechColors.green, size: 20),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Text('Pendapatan',
                                        style: TextStyle(fontSize: 11, color: Colors.grey)),
                                    Text(
                                      formatRp(todayNet),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                        fontSize: 14,
                                        fontWeight: FontWeight.w800,
                                        color: GasTechColors.green,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
                if (activeDocs.isEmpty)
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Row(
                        children: [
                          Icon(Icons.delivery_dining_rounded,
                              size: 32, color: Colors.grey.shade400),
                          const SizedBox(width: 12),
                          const Expanded(
                            child: Text(
                              'Belum ada order aktif. Nyalakan status ONLINE di atas untuk menerima orderan masuk otomatis.',
                              style: TextStyle(fontSize: 12),
                            ),
                          ),
                        ],
                      ),
                    ),
                  )
                else
                  ...activeDocs.map((doc) => ActiveOrderCard(
                        orderId: doc.id,
                        order: doc.data(),
                        uid: uid,
                        courierName: courierName,
                        courierQrisUrl: courierQrisUrl,
                        adminQrisUrl: adminQrisUrl,
                      )),
              ],
            );
          },
        ),
            ],
          ),
        ),
      ],
    );
  }
}

class _OrderListTab extends StatefulWidget {
  const _OrderListTab({required this.uid, required this.courierName});
  final String uid;
  final String courierName;

  @override
  State<_OrderListTab> createState() => _OrderListTabState();
}

class _OrderListTabState extends State<_OrderListTab> {
  late final Stream<QuerySnapshot<Map<String, dynamic>>> _ordersStream;
  final _searchCtrl = TextEditingController();
  String _filter = 'ALL';
  String _period = 'ALL';
  String _query = '';

  @override
  void initState() {
    super.initState();
    _ordersStream = FirebaseFirestore.instance
        .collection('orders')
        .where('courierId', isEqualTo: widget.uid)
        .orderBy('createdAt', descending: true)
        .limit(80)
        .snapshots();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Column(
      children: [
        // Header melengkung merah ala Nujek untuk Tab Orderan
        Container(
          width: double.infinity,
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
          decoration: BoxDecoration(
            gradient: LinearGradient(
              colors: isDark
                  ? [GasTechColors.redDark, const Color(0xFF6B0F26)]
                  : [GasTechColors.red, const Color(0xFFB71C1C)],
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
            ),
            borderRadius: const BorderRadius.vertical(bottom: Radius.circular(24)),
          ),
          child: TextField(
            controller: _searchCtrl,
            onChanged: (v) => setState(() => _query = v.trim().toLowerCase()),
            decoration: InputDecoration(
              hintText: 'Cari kode order (GT-...) atau nama pelanggan',
              prefixIcon: const Icon(Icons.search, size: 20, color: GasTechColors.red),
              suffixIcon: _query.isNotEmpty
                  ? IconButton(
                      icon: const Icon(Icons.clear, size: 18),
                      onPressed: () {
                        _searchCtrl.clear();
                        setState(() => _query = '');
                      },
                    )
                  : null,
              isDense: true,
              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Status',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        color: isDark ? Colors.white60 : Colors.grey.shade700,
                      ),
                    ),
                    const SizedBox(height: 4),
                    DropdownButtonFormField<String>(
                      value: _filter,
                      isDense: true,
                      isExpanded: true,
                      decoration: InputDecoration(
                        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: isDark ? Colors.white : GasTechColors.black,
                      ),
                      items: const [
                        DropdownMenuItem(value: 'ALL', child: Text('Semua')),
                        DropdownMenuItem(value: 'ACTIVE', child: Text('Aktif')),
                        DropdownMenuItem(value: 'COMPLETED', child: Text('Selesai')),
                      ],
                      onChanged: (v) {
                        if (v != null) setState(() => _filter = v);
                      },
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Waktu',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        color: isDark ? Colors.white60 : Colors.grey.shade700,
                      ),
                    ),
                    const SizedBox(height: 4),
                    DropdownButtonFormField<String>(
                      value: _period,
                      isDense: true,
                      isExpanded: true,
                      decoration: InputDecoration(
                        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: isDark ? Colors.white : GasTechColors.black,
                      ),
                      items: const [
                        DropdownMenuItem(value: 'ALL', child: Text('Semua Waktu')),
                        DropdownMenuItem(value: 'TODAY', child: Text('Hari Ini')),
                        DropdownMenuItem(value: 'WEEK', child: Text('Minggu Ini')),
                      ],
                      onChanged: (v) {
                        if (v != null) setState(() => _period = v);
                      },
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
            stream: _ordersStream,
            builder: (context, snap) {
              if (snap.connectionState == ConnectionState.waiting && !snap.hasData) {
                return const Center(child: CircularProgressIndicator());
              }
              final all = snap.data?.docs ?? [];
              final now = DateTime.now();
              final startToday = DateTime(now.year, now.month, now.day);
              final startWeek = startToday.subtract(Duration(days: now.weekday - 1));

              final docs = all.where((d) {
                final data = d.data();
                final st = data['status'];
                if (_filter == 'COMPLETED' && st != 'COMPLETED') return false;
                if (_filter == 'ACTIVE' && (st == 'COMPLETED' || st == 'CANCELLED')) return false;

                if (_period != 'ALL') {
                  final ts = (data['completedAt'] ?? data['createdAt']) as Timestamp?;
                  if (ts == null) return false;
                  final dt = ts.toDate();
                  if (_period == 'TODAY' && dt.isBefore(startToday)) return false;
                  if (_period == 'WEEK' && dt.isBefore(startWeek)) return false;
                }

                if (_query.isNotEmpty) {
                  final code = (data['code'] ?? '').toString().toLowerCase();
                  final cust = (data['customerName'] ?? '').toString().toLowerCase();
                  final wa = (data['customerWa'] ?? '').toString().toLowerCase();
                  if (!code.contains(_query) && !cust.contains(_query) && !wa.contains(_query)) {
                    return false;
                  }
                }
                return true;
              }).toList();

              if (docs.isEmpty) {
                return const Center(child: Text('Belum ada daftar orderan.'));
              }

              return ListView.builder(
                padding: const EdgeInsets.all(16),
                itemCount: docs.length,
                itemBuilder: (context, i) {
                  final o = docs[i].data();
                  final st = (o['status'] ?? '-') as String;
                  final payment = Map<String, dynamic>.from(o['payment'] ?? {});
                  final amount = payment['amount'] ?? o['fare'] ?? 0;
                  final isPaid = payment['status'] == 'PAID';

                  return Card(
                    margin: const EdgeInsets.only(bottom: 10),
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                '${o['code'] ?? '-'} • ${serviceDisplayName(o)}',
                                style: const TextStyle(fontWeight: FontWeight.bold),
                              ),
                              Text(
                                _statusLabel[st] ?? st,
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.bold,
                                  color: st == 'COMPLETED'
                                      ? Colors.green.shade600
                                      : GasTechColors.red,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Text(
                              'Pelanggan: ${o['customerName'] ?? '-'} (${maskWa((o['customerWa'] ?? '').toString())})',
                              style: const TextStyle(fontSize: 13)),
                          Text(
                              '${pickupLabelFor(o['serviceType']?.toString())}: ${o['pickupAddress'] ?? '-'}',
                              style: const TextStyle(fontSize: 12)),
                          Text(
                              '${dropoffLabelFor(o['serviceType']?.toString())}: ${o['dropoffAddress'] ?? '-'}',
                              style: const TextStyle(fontSize: 12)),
                          if ((o['charterSchedule'] ?? '').toString().isNotEmpty ||
                              (o['charterDuration'] ?? '').toString().isNotEmpty) ...[
                            const SizedBox(height: 6),
                            Container(
                              width: double.infinity,
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              decoration: BoxDecoration(
                                color: Colors.indigo.withValues(alpha: 0.1),
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(color: Colors.indigo.withValues(alpha: 0.35)),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  if ((o['charterSchedule'] ?? '').toString().isNotEmpty)
                                    Text(
                                      'Jadwal Carteran: ${o['charterSchedule']}',
                                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                                    ),
                                  if ((o['charterDuration'] ?? '').toString().isNotEmpty)
                                    Text(
                                      'Lama Carteran: ${o['charterDuration']}',
                                      style: const TextStyle(fontSize: 12),
                                    ),
                                ],
                              ),
                            ),
                          ],
                          const SizedBox(height: 8),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                'Rp$amount (${isPaid ? 'LUNAS ${payment['method'] ?? ''}' : 'Belum Bayar'})',
                                style: const TextStyle(fontWeight: FontWeight.bold),
                              ),
                              TextButton.icon(
                                onPressed: () {
                                  Navigator.push(
                                    context,
                                    MaterialPageRoute(
                                      builder: (_) => OrderChatScreen(
                                        orderId: docs[i].id,
                                        orderCode: (o['code'] ?? '-').toString(),
                                        customerName: (o['customerName'] ?? 'Pelanggan').toString(),
                                        courierName: widget.courierName,
                                      ),
                                    ),
                                  );
                                },
                                icon: const Icon(Icons.forum, size: 15, color: Colors.green),
                                label: const Text('Lihat Chat',
                                    style: TextStyle(color: Colors.green, fontSize: 12)),
                              ),
                            ],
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
      ],
    );
  }
}

const _ewalletOptions = <String>[
  'DANA',
  'OVO',
  'GoPay',
  'ShopeePay',
  'LinkAja',
  'i.Saku',
  'Sakuku',
  'AstraPay',
  'Jenius Pay',
];

const _bankOptions = <String>[
  'BRI',
  'BCA',
  'BNI',
  'Mandiri',
  'BSI (Bank Syariah Indonesia)',
  'Bank Kaltimtara',
  'BTN',
  'CIMB Niaga',
  'Bank Danamon',
  'Bank Permata',
  'OCBC NISP',
  'Panin Bank',
  'Maybank Indonesia',
  'Bank Mega',
  'Bank Sinarmas',
  'BTPN / Jenius',
  'Bank Jago',
  'SeaBank',
  'Bank Neo Commerce (BNC)',
  'Allo Bank',
  'Blu by BCA Digital',
  'Bank Muamalat',
  'KB Bukopin',
  'Bank BJB',
  'Bank DKI',
  'Bank Jateng',
  'Bank Jatim',
  'Bank Kalbar',
  'Bank Kalsel',
  'Bank Kalteng',
  'Bank Sulselbar',
  'Bank SulutGo',
  'Bank Papua',
  'Bank Lainnya',
];

class _WalletTab extends StatefulWidget {
  const _WalletTab({
    required this.uid,
    required this.profile,
    this.courierMinBalance = -20000,
  });
  final String uid;
  final Map<String, dynamic> profile;
  final int courierMinBalance;

  @override
  State<_WalletTab> createState() => _WalletTabState();
}

class _WalletTabState extends State<_WalletTab> {
  late final Stream<QuerySnapshot<Map<String, dynamic>>> _withdrawalsStream;
  late final Stream<QuerySnapshot<Map<String, dynamic>>> _ledgerStream;
  late final Stream<QuerySnapshot<Map<String, dynamic>>> _walletOrdersStream;
  final _amountCtrl = TextEditingController();
  final _accountNumCtrl = TextEditingController();
  final _holderNameCtrl = TextEditingController();
  String _destType = 'EWALLET';
  String _selectedProvider = _ewalletOptions.first;
  bool _busy = false;
  String? _msg;

  @override
  void initState() {
    super.initState();
    _withdrawalsStream = FirebaseFirestore.instance
        .collection('withdrawals')
        .where('courierId', isEqualTo: widget.uid)
        .orderBy('createdAt', descending: true)
        .limit(10)
        .snapshots();
    _ledgerStream = FirebaseFirestore.instance
        .collection('ledger')
        .where('courierId', isEqualTo: widget.uid)
        .orderBy('createdAt', descending: true)
        .limit(20)
        .snapshots();
    _walletOrdersStream = FirebaseFirestore.instance
        .collection('orders')
        .where('courierId', isEqualTo: widget.uid)
        .orderBy('createdAt', descending: true)
        .limit(100)
        .snapshots();
    _holderNameCtrl.text = (widget.profile['name'] ?? '').toString();
    _loadSavedDestination();
  }

  @override
  void dispose() {
    _amountCtrl.dispose();
    _accountNumCtrl.dispose();
    _holderNameCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadSavedDestination() async {
    final prefs = await SharedPreferences.getInstance();
    final savedType = prefs.getString('wd_dest_type');
    final savedProvider = prefs.getString('wd_provider');
    final savedNum = prefs.getString('wd_account_num');
    final savedHolder = prefs.getString('wd_holder_name');
    if (!mounted) return;
    setState(() {
      if (savedType == 'BANK' || savedType == 'EWALLET') {
        _destType = savedType!;
      }
      final list = _destType == 'BANK' ? _bankOptions : _ewalletOptions;
      if (savedProvider != null && list.contains(savedProvider)) {
        _selectedProvider = savedProvider;
      } else {
        _selectedProvider = list.first;
      }
      if (savedNum != null && savedNum.isNotEmpty) {
        _accountNumCtrl.text = savedNum;
      }
      if (savedHolder != null && savedHolder.isNotEmpty) {
        _holderNameCtrl.text = savedHolder;
      }
    });
  }

  Future<void> _requestWithdrawal(int balance) async {
    final amount = int.tryParse(_amountCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
    final accNum = _accountNumCtrl.text.replaceAll(RegExp(r'[^0-9]'), '');
    final holder = _holderNameCtrl.text.trim();

    if (amount < 10000) {
      setState(() => _msg = 'Minimal tarik saldo Rp10.000');
      return;
    }
    if (amount > balance) {
      setState(() => _msg = 'Saldo tidak mencukupi');
      return;
    }
    if (accNum.length < 6) {
      setState(
        () => _msg = _destType == 'EWALLET'
            ? 'Masukkan nomor HP $_selectedProvider yang valid'
            : 'Masukkan nomor rekening $_selectedProvider yang valid',
      );
      return;
    }
    if (holder.isEmpty) {
      setState(() => _msg = 'Isi nama pemilik rekening / akun');
      return;
    }

    final dest = '$_selectedProvider • $accNum a.n. $holder';

    setState(() {
      _busy = true;
      _msg = null;
    });
    try {
      await FirebaseFirestore.instance.collection('withdrawals').add({
        'courierId': widget.uid,
        'courierName': widget.profile['name'] ?? 'Kurir',
        'amount': amount,
        'destination': dest,
        'status': 'REQUESTED',
        'transferProofUrl': null,
        'note': null,
        'createdAt': FieldValue.serverTimestamp(),
        'processedAt': null,
        'processedBy': null,
      });
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('wd_dest_type', _destType);
      await prefs.setString('wd_provider', _selectedProvider);
      await prefs.setString('wd_account_num', accNum);
      await prefs.setString('wd_holder_name', holder);

      _amountCtrl.clear();
      setState(() => _msg = 'Permintaan tarik saldo ke $dest terkirim ke admin.');
    } catch (e) {
      setState(() => _msg = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final balance = (widget.profile['balance'] ?? 0) as int;
    final withdrawalsStream = _withdrawalsStream;
    final ledgerStream = _ledgerStream;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Container(
          decoration: BoxDecoration(
            gradient: const LinearGradient(
              colors: [GasTechColors.red, Color(0xFFB71C1C)],
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
            ),
            borderRadius: BorderRadius.circular(18),
            boxShadow: [
              BoxShadow(
                color: GasTechColors.red.withValues(alpha: 0.28),
                blurRadius: 14,
                offset: const Offset(0, 6),
              ),
            ],
          ),
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Saldo Dapat Ditarik', style: TextStyle(color: Colors.white70, fontSize: 12)),
                const SizedBox(height: 6),
                Text(
                  formatRp(balance),
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 30,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                if (balance < 0)
                  Container(
                    margin: const EdgeInsets.only(top: 8),
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: 0.16),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: Colors.white.withValues(alpha: 0.35)),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(Icons.info_outline_rounded, color: Colors.white, size: 16),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            balance < widget.courierMinBalance
                                ? 'Saldo melewati batas minus (${formatRp(widget.courierMinBalance)}). Kurang top-up minimal ${formatRp(widget.courierMinBalance - balance)} lagi agar bisa ONLINE kembali (total komisi: ${formatRp(-balance)}).'
                                : 'Saldo minus (komisi 10% dari order Cash / QRIS Kurir). Silakan setor ke QRIS GasTech sebelum melewati batas ${formatRp(widget.courierMinBalance)}.',
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 12,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                const SizedBox(height: 14),
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: Colors.white,
                      backgroundColor: Colors.white.withValues(alpha: 0.14),
                      side: const BorderSide(color: Colors.white54),
                    ),
                    onPressed: () => showAdminCommissionQrisDialog(context),
                    icon: const Icon(Icons.qr_code_2, color: Colors.white),
                    label: const Text('Setor Komisi / Top-Up (QRIS GasTech)'),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        // Ringkasan Pendapatan (Hari Ini, Minggu Ini, Bulan Ini)
        StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: _walletOrdersStream,
          builder: (context, oSnap) {
            final now = DateTime.now();
            final startToday = DateTime(now.year, now.month, now.day);
            final startWeek = startToday.subtract(Duration(days: now.weekday - 1));
            final startMonth = DateTime(now.year, now.month, 1);

            var dayCnt = 0, dayNet = 0;
            var weekCnt = 0, weekNet = 0;
            var monthCnt = 0, monthNet = 0, monthGross = 0, monthComm = 0;

            for (final d in oSnap.data?.docs ?? []) {
              final od = d.data();
              if (od['status'] != 'COMPLETED') continue;
              final ts = (od['completedAt'] ?? od['createdAt']) as Timestamp?;
              if (ts == null) continue;
              final dt = ts.toDate();
              final fare = ((od['fare'] ?? 0) as num).round();
              final comm = ((od['commission'] ?? 0) as num).round();
              final net = ((od['courierNet'] ?? (fare - comm)) as num).round();
              if (!dt.isBefore(startMonth)) {
                monthCnt++;
                monthNet += net;
                monthGross += fare;
                monthComm += comm;
              }
              if (!dt.isBefore(startWeek)) {
                weekCnt++;
                weekNet += net;
              }
              if (!dt.isBefore(startToday)) {
                dayCnt++;
                dayNet += net;
              }
            }

            Widget statTile(String label, int cnt, int net) => Expanded(
                  child: Container(
                    padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 8),
                    decoration: BoxDecoration(
                      color: GasTechColors.red.withValues(alpha: 0.08),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Column(
                      children: [
                        Text(label, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600)),
                        const SizedBox(height: 4),
                        Text(
                          formatRp(net),
                          style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w800,
                            color: GasTechColors.red,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text('$cnt order', style: const TextStyle(fontSize: 10)),
                      ],
                    ),
                  ),
                );

            return Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Ringkasan Pendapatan Bersih',
                      style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        statTile('Hari Ini', dayCnt, dayNet),
                        const SizedBox(width: 8),
                        statTile('Minggu Ini', weekCnt, weekNet),
                        const SizedBox(width: 8),
                        statTile('Bulan Ini', monthCnt, monthNet),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                      decoration: BoxDecoration(
                        color: Colors.grey.withValues(alpha: 0.1),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            'Kotor Bulan Ini: ${formatRp(monthGross)}',
                            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                          ),
                          Text(
                            'Komisi: -${formatRp(monthComm)}',
                            style: const TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: GasTechColors.red,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Ajukan Tarik Saldo',
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold)),
                const SizedBox(height: 12),
                const Text('Nominal (Rp)',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                const SizedBox(height: 6),
                TextField(
                  controller: _amountCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    hintText: 'Contoh: 50000',
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: ChoiceChip(
                        avatar: Icon(
                          Icons.account_balance_wallet,
                          size: 16,
                          color: _destType == 'EWALLET' ? Colors.white : GasTechColors.red,
                        ),
                        label: const Center(child: Text('E-Wallet')),
                        selected: _destType == 'EWALLET',
                        selectedColor: GasTechColors.red,
                        labelStyle: TextStyle(
                          color: _destType == 'EWALLET' ? Colors.white : null,
                          fontWeight: FontWeight.bold,
                        ),
                        onSelected: (_) => setState(() {
                          _destType = 'EWALLET';
                          _selectedProvider = _ewalletOptions.first;
                        }),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: ChoiceChip(
                        avatar: Icon(
                          Icons.account_balance,
                          size: 16,
                          color: _destType == 'BANK' ? Colors.white : GasTechColors.red,
                        ),
                        label: const Center(child: Text('Bank')),
                        selected: _destType == 'BANK',
                        selectedColor: GasTechColors.red,
                        labelStyle: TextStyle(
                          color: _destType == 'BANK' ? Colors.white : null,
                          fontWeight: FontWeight.bold,
                        ),
                        onSelected: (_) => setState(() {
                          _destType = 'BANK';
                          _selectedProvider = _bankOptions.first;
                        }),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Text(
                  _destType == 'BANK' ? 'Pilih Nama Bank' : 'Pilih E-Wallet',
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 6),
                DropdownButtonFormField<String>(
                  value: (_destType == 'BANK' ? _bankOptions : _ewalletOptions)
                          .contains(_selectedProvider)
                      ? _selectedProvider
                      : (_destType == 'BANK' ? _bankOptions.first : _ewalletOptions.first),
                  isExpanded: true,
                  decoration: const InputDecoration(
                  ),
                  items: (_destType == 'BANK' ? _bankOptions : _ewalletOptions)
                      .map((name) => DropdownMenuItem(value: name, child: Text(name)))
                      .toList(),
                  onChanged: (v) {
                    if (v != null) setState(() => _selectedProvider = v);
                  },
                ),
                const SizedBox(height: 12),
                Text(
                  _destType == 'BANK'
                      ? 'Nomor Rekening $_selectedProvider'
                      : 'Nomor HP $_selectedProvider',
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: _accountNumCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    hintText: _destType == 'BANK' ? 'Contoh: 1234567890' : 'Contoh: 0812xxxxxxxx',
                  ),
                ),
                const SizedBox(height: 12),
                const Text(
                  'Nama Pemilik Rekening / Akun',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: _holderNameCtrl,
                  textCapitalization: TextCapitalization.words,
                  decoration: const InputDecoration(
                    hintText: 'Sesuai nama di rekening / e-wallet',
                  ),
                ),
                if (_msg != null) ...[
                  const SizedBox(height: 8),
                  Text(_msg!, style: const TextStyle(color: GasTechColors.red, fontSize: 12)),
                ],
                const SizedBox(height: 12),
                ElevatedButton(
                  onPressed: _busy ? null : () => _requestWithdrawal(balance),
                  child: Text(_busy ? 'Mengirim...' : 'Tarik Saldo'),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        const Text('Status Tarik Saldo', style: TextStyle(fontWeight: FontWeight.bold)),
        const SizedBox(height: 6),
        StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: withdrawalsStream,
          builder: (context, snap) {
            final docs = snap.data?.docs ?? [];
            if (docs.isEmpty) {
              return const Text('Belum ada riwayat penarikan.', style: TextStyle(fontSize: 12));
            }
            return Column(
              children: docs.map((d) {
                final w = d.data();
                return Card(
                  child: ListTile(
                    title: Text('Rp${w['amount']} — ${w['destination']}'),
                    subtitle: Text(w['note'] ?? w['status']),
                    trailing: Text(
                      w['status'] == 'PAID'
                          ? 'SELESAI'
                          : w['status'] == 'REJECTED'
                              ? 'DITOLAK'
                              : 'MENUNGGU',
                      style: TextStyle(
                        fontWeight: FontWeight.bold,
                        fontSize: 12,
                        color: w['status'] == 'PAID'
                            ? Colors.green.shade600
                            : w['status'] == 'REJECTED'
                                ? GasTechColors.red
                                : Colors.orange.shade800,
                      ),
                    ),
                  ),
                );
              }).toList(),
            );
          },
        ),
        const SizedBox(height: 16),
        const Text('Riwayat Saldo (Ledger)', style: TextStyle(fontWeight: FontWeight.bold)),
        const SizedBox(height: 6),
        StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: ledgerStream,
          builder: (context, snap) {
            final docs = snap.data?.docs ?? [];
            if (docs.isEmpty) {
              return const Text('Belum ada mutasi saldo.', style: TextStyle(fontSize: 12));
            }
            return Column(
              children: docs.map((d) {
                final l = d.data();
                final amt = (l['amount'] ?? 0) as int;
                return Card(
                  child: ListTile(
                    title: Text(l['note'] ?? l['type'] ?? '-'),
                    trailing: Text(
                      '${amt >= 0 ? '+' : ''}Rp$amt',
                      style: TextStyle(
                        fontWeight: FontWeight.bold,
                        color: amt >= 0 ? Colors.green.shade600 : GasTechColors.red,
                      ),
                    ),
                  ),
                );
              }).toList(),
            );
          },
        ),
      ],
    );
  }
}

class ActiveOrderCard extends StatefulWidget {
  const ActiveOrderCard({
    super.key,
    required this.orderId,
    required this.order,
    required this.uid,
    required this.courierName,
    this.courierQrisUrl = '',
    this.adminQrisUrl = '',
  });

  final String orderId;
  final Map<String, dynamic> order;
  final String uid;
  final String courierName;
  final String courierQrisUrl;
  final String adminQrisUrl;

  @override
  State<ActiveOrderCard> createState() => _ActiveOrderCardState();
}

class _ShopItemInput {
  _ShopItemInput({String name = '', int qty = 1, int estPrice = 0})
      : nameCtrl = TextEditingController(text: name),
        qtyCtrl = TextEditingController(text: '${qty < 1 ? 1 : qty}'),
        priceCtrl = TextEditingController(text: estPrice > 0 ? '$estPrice' : '');

  final TextEditingController nameCtrl;
  final TextEditingController qtyCtrl;
  final TextEditingController priceCtrl;

  void dispose() {
    nameCtrl.dispose();
    qtyCtrl.dispose();
    priceCtrl.dispose();
  }
}

class _ActiveOrderCardState extends State<ActiveOrderCard> {
  String _selectedMethod = 'CASH';
  bool _useBackupAdminQris = false;
  bool _busy = false;
  bool _uploadingPhoto = false;
  bool _editingCustom = false;
  final Set<int> _checkedItems = {};
  final List<_ShopItemInput> _shopItems = [];

  late String _serviceType;
  late TextEditingController _pickupCtrl;
  late TextEditingController _dropoffCtrl;
  late TextEditingController _fareCtrl;
  late TextEditingController _shoppingCtrl;
  late TextEditingController _noteCtrl;

  @override
  void initState() {
    super.initState();
    final o = widget.order;
    _serviceType = (o['serviceType'] ?? 'RIDE').toString();
    _pickupCtrl = TextEditingController(text: (o['pickupAddress'] ?? '').toString());
    _dropoffCtrl = TextEditingController(text: (o['dropoffAddress'] ?? '').toString());
    _fareCtrl = TextEditingController(text: '${o['fare'] ?? 10000}');
    _shoppingCtrl = TextEditingController(text: '${o['shoppingTotal'] ?? 0}');
    _noteCtrl = TextEditingController(text: (o['note'] ?? '').toString());
    final existingItems = (o['items'] as List?) ?? [];
    for (final raw in existingItems) {
      if (raw is Map) {
        _shopItems.add(
          _ShopItemInput(
            name: (raw['name'] ?? '').toString(),
            qty: ((raw['qty'] ?? 1) as num).round(),
            estPrice: ((raw['estPrice'] ?? 0) as num).round(),
          ),
        );
      }
    }
    if (_serviceType == 'SHOP' && _shopItems.isEmpty) {
      _shopItems.add(_ShopItemInput());
    }
  }

  void _recalcShoppingFromItems() {
    var total = 0;
    for (final item in _shopItems) {
      final q = int.tryParse(item.qtyCtrl.text.trim()) ?? 1;
      final p = int.tryParse(item.priceCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
      total += (q < 1 ? 1 : q) * p;
    }
    _shoppingCtrl.text = '$total';
  }

  List<Map<String, dynamic>> _buildCleanItems() {
    if (_serviceType != 'SHOP') return [];
    final out = <Map<String, dynamic>>[];
    for (final item in _shopItems) {
      final name = item.nameCtrl.text.trim();
      if (name.isEmpty) continue;
      final q = int.tryParse(item.qtyCtrl.text.trim()) ?? 1;
      final p = int.tryParse(item.priceCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
      out.add({
        'name': name,
        'qty': q < 1 ? 1 : q,
        'estPrice': p < 0 ? 0 : p,
      });
    }
    return out;
  }

  @override
  void dispose() {
    for (final item in _shopItems) {
      item.dispose();
    }
    _pickupCtrl.dispose();
    _dropoffCtrl.dispose();
    _fareCtrl.dispose();
    _shoppingCtrl.dispose();
    _noteCtrl.dispose();
    super.dispose();
  }

  Future<void> _uploadProofPhoto() async {
    final existing = List<String>.from((widget.order['photos'] as List?) ?? []);
    if (existing.length >= 3) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Maksimal 3 foto bukti per order.')),
        );
      }
      return;
    }

    final picker = ImagePicker();
    final picked = await picker.pickImage(
      source: ImageSource.camera,
      imageQuality: 60,
      maxWidth: 640,
      maxHeight: 640,
    );
    if (picked == null) return;

    setState(() => _uploadingPhoto = true);
    try {
      final bytes = await picked.readAsBytes();
      if (bytes.length > 220 * 1024) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Ukuran foto terlalu besar, coba ambil ulang.')),
          );
        }
        return;
      }
      final dataUri = 'data:image/jpeg;base64,${base64Encode(bytes)}';
      existing.add(dataUri);
      await FirebaseFirestore.instance.collection('orders').doc(widget.orderId).update({
        'photos': existing,
        'updatedAt': FieldValue.serverTimestamp(),
      });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Foto bukti berhasil tersimpan & terkirim ke Admin!')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Gagal menyimpan foto bukti: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _uploadingPhoto = false);
    }
  }

  Future<void> _saveCustomDetails() async {
    setState(() => _busy = true);
    try {
      final db = FirebaseFirestore.instance;
      final fare = int.tryParse(_fareCtrl.text.trim()) ?? (widget.order['fare'] ?? 10000) as int;
      final cleanItems = _buildCleanItems();
      final shopping = _serviceType == 'SHOP'
          ? (int.tryParse(_shoppingCtrl.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0)
          : 0;
      var commPct = 10.0;
      try {
        final sSnap = await db.collection('settings').doc('app').get();
        final rawPct = sSnap.data()?['commissionPercent'];
        if (rawPct is num && rawPct >= 0 && rawPct <= 100) commPct = rawPct.toDouble();
      } catch (_) {}
      final commission = ((fare * commPct) / 100).round();
      final payment = Map<String, dynamic>.from(widget.order['payment'] ?? {});
      payment['amount'] = fare + shopping;

      await db.collection('orders').doc(widget.orderId).update({
        'serviceType': _serviceType,
        'pickupAddress': _pickupCtrl.text.trim().isEmpty ? '-' : _pickupCtrl.text.trim(),
        'dropoffAddress': _dropoffCtrl.text.trim().isEmpty ? '-' : _dropoffCtrl.text.trim(),
        'fare': fare,
        'shoppingTotal': shopping,
        'items': cleanItems,
        'commission': commission,
        'courierNet': fare - commission,
        'note': _noteCtrl.text.trim(),
        'payment': payment,
        'updatedAt': FieldValue.serverTimestamp(),
      });
      if (mounted) {
        setState(() => _editingCustom = false);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Detail custom order tersimpan & terkirim ke admin.')),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sendAutoArrivedReceiptWa() async {
    final ok = await sendOrderEventWa(widget.orderId, 'order-arrived');
    if (mounted && ok) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Nota & barcode QRIS otomatis dikirim ke WA pelanggan!'),
          backgroundColor: Colors.green,
        ),
      );
    }
  }

  Future<void> _advanceStatus(String nextStatus) async {
    setState(() => _busy = true);
    try {
      await FirebaseFirestore.instance.collection('orders').doc(widget.orderId).update({
        'status': nextStatus,
        'updatedAt': FieldValue.serverTimestamp(),
      });
      await syncPublicTracking(
        code: (widget.order['code'] ?? '').toString(),
        status: nextStatus,
        serviceType: _serviceType,
        areaName: (widget.order['areaName'] ?? 'Pulau Nunukan').toString(),
        courierName: widget.courierName,
      );
      if (nextStatus == 'ARRIVED') {
        await _sendAutoArrivedReceiptWa();
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _markPaidAndComplete() async {
    setState(() => _busy = true);
    final messenger = ScaffoldMessenger.of(context);
    try {
      final db = FirebaseFirestore.instance;
      final fare = int.tryParse(_fareCtrl.text.trim()) ?? (widget.order['fare'] ?? 10000) as int;
      final shopping = int.tryParse(_shoppingCtrl.text.trim()) ?? 0;

      // Baca persentase komisi dari settings/app (default 10%)
      var commPct = 10.0;
      try {
        final sSnap = await db.collection('settings').doc('app').get();
        final rawPct = sSnap.data()?['commissionPercent'];
        if (rawPct is num && rawPct >= 0 && rawPct <= 100) commPct = rawPct.toDouble();
      } catch (_) {}
      final commission = ((fare * commPct) / 100).round();

      final payment = Map<String, dynamic>.from(widget.order['payment'] ?? {});
      payment['amount'] = fare + shopping;
      final alreadyPaid = payment['status'] == 'PAID';

      if (!alreadyPaid) {
        final hasCourierQris =
            courierAvatarProvider(widget.courierQrisUrl) != null && !_useBackupAdminQris;
        payment['status'] = 'PAID';
        payment['method'] = _selectedMethod;
        if (_selectedMethod == 'QRIS') {
          payment['qrisOwner'] = hasCourierQris ? 'COURIER' : 'ADMIN';
        }
        payment['markedBy'] = 'courier:${widget.uid}';
        payment['paidAt'] = Timestamp.now();
      }

      final payMethod = (payment['method'] ?? _selectedMethod).toString();
      final qrisOwner = payment['qrisOwner']?.toString();
      // Potong komisi otomatis jika Cash atau QRIS Pribadi Kurir (uang langsung diterima kurir)
      final autoDeductCommission =
          commission > 0 && (payMethod == 'CASH' || (payMethod == 'QRIS' && qrisOwner == 'COURIER'));
      final code = (widget.order['code'] ?? '-').toString();

      await db.runTransaction((tx) async {
        final orderRef = db.collection('orders').doc(widget.orderId);
        final courierRef = db.collection('couriers').doc(widget.uid);
        final orderSnap = await tx.get(orderRef);
        final alreadySettled = orderSnap.data()?['settled'] == true;

        var markSettled = alreadySettled;
        if (autoDeductCommission && !alreadySettled) {
          final courierSnap = await tx.get(courierRef);
          if (courierSnap.exists) {
            final currentBal = ((courierSnap.data()?['balance'] ?? 0) as num).round();
            final newBal = currentBal - commission;
            final label = payMethod == 'QRIS' ? 'QRIS Kurir' : 'Cash';

            tx.update(courierRef, {
              'balance': newBal,
              'updatedAt': FieldValue.serverTimestamp(),
            });
            tx.set(db.collection('ledger').doc(), {
              'courierId': widget.uid,
              'type': 'COMMISSION',
              'amount': -commission,
              'balanceAfter': newBal,
              'orderId': widget.orderId,
              'note': 'Order $code ($label): potongan komisi otomatis Rp$commission',
              'createdAt': FieldValue.serverTimestamp(),
            });
            markSettled = true;
          }
        }

        tx.update(orderRef, {
          'serviceType': _serviceType,
          'pickupAddress': _pickupCtrl.text.trim().isEmpty ? '-' : _pickupCtrl.text.trim(),
          'dropoffAddress': _dropoffCtrl.text.trim().isEmpty ? '-' : _dropoffCtrl.text.trim(),
          'fare': fare,
          'shoppingTotal': shopping,
          'commission': commission,
          'courierNet': fare - commission,
          'note': _noteCtrl.text.trim(),
          'status': 'COMPLETED',
          'payment': payment,
          if (markSettled) 'settled': true,
          'completedAt': FieldValue.serverTimestamp(),
          'updatedAt': FieldValue.serverTimestamp(),
        });
      });

      await syncPublicTracking(
        code: code,
        status: 'COMPLETED',
        serviceType: _serviceType,
        areaName: (widget.order['areaName'] ?? 'Pulau Nunukan').toString(),
        courierId: widget.uid,
        courierName: widget.courierName,
      );
      // Kirim ucapan terima kasih + link rating bintang otomatis ke WA customer
      unawaited(sendOrderEventWa(widget.orderId, 'order-completed'));

      if (mounted) {
        messenger.showSnackBar(
          SnackBar(
            content: Text(
              autoDeductCommission
                  ? 'Order selesai! Komisi Rp$commission otomatis terpotong dari saldo.'
                  : 'Order selesai! Menunggu verifikasi QRIS Admin untuk masuk ke saldo.',
            ),
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        messenger.showSnackBar(SnackBar(content: Text('Gagal menyelesaikan order: $e')));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final o = widget.order;
    final status = (o['status'] ?? 'ACCEPTED') as String;
    final payment = Map<String, dynamic>.from(o['payment'] ?? {});
    final isPaid = payment['status'] == 'PAID';
    final amount = payment['amount'] ?? o['fare'] ?? 0;
    final items = (o['items'] as List?) ?? [];
    final photos = (o['photos'] as List?) ?? [];

    final idx = _statusFlow.indexOf(status);
    final nextStatus = (idx >= 0 && idx < _statusFlow.length - 1) ? _statusFlow[idx + 1] : null;

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  o['code'] ?? '-',
                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
                ),
                Chip(
                  label: Text(
                    statusLabelFor(status, _serviceType),
                    style: const TextStyle(color: Colors.white, fontSize: 11),
                  ),
                  backgroundColor: GasTechColors.black,
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              'Pelanggan: ${o['customerName'] ?? '-'} (${maskWa((o['customerWa'] ?? '').toString())})',
            ),
            if ((o['charterSchedule'] ?? '').toString().isNotEmpty ||
                (o['charterDuration'] ?? '').toString().isNotEmpty) ...[
              const SizedBox(height: 8),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: Colors.indigo.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: Colors.indigo.withValues(alpha: 0.4)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Detail Carteran Sekolah',
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: Colors.indigo),
                    ),
                    if ((o['charterSchedule'] ?? '').toString().isNotEmpty) ...[
                      const SizedBox(height: 3),
                      Text(
                        'Jadwal: ${o['charterSchedule']}',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                      ),
                    ],
                    if ((o['charterDuration'] ?? '').toString().isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(
                        'Lama Carteran: ${o['charterDuration']}',
                        style: const TextStyle(fontSize: 12),
                      ),
                    ],
                  ],
                ),
              ),
            ],
            const SizedBox(height: 8),

            // Tombol Chat Relay Pelanggan (Privasi Terjaga) + Custom Order + Foto Bukti
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                Builder(
                  builder: (_) {
                    final unread = ((o['courierUnreadChat'] ?? 0) as num).round();
                    return ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: Colors.green.shade700,
                        foregroundColor: Colors.white,
                        minimumSize: const Size(0, 40),
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                      ),
                      onPressed: () {
                        Navigator.push(
                          context,
                          MaterialPageRoute(
                            builder: (_) => OrderChatScreen(
                              orderId: widget.orderId,
                              orderCode: (o['code'] ?? '-').toString(),
                              customerName: (o['customerName'] ?? 'Pelanggan').toString(),
                              courierName: widget.courierName,
                            ),
                          ),
                        );
                      },
                      icon: const Icon(Icons.forum, size: 16),
                      label: Text(unread > 0 ? 'Chat Pelanggan ($unread baru)' : 'Chat Pelanggan'),
                    );
                  },
                ),
                if (_serviceType == 'SEND' || _serviceType == 'SHOP')
                  OutlinedButton.icon(
                    onPressed: _uploadingPhoto ? null : _uploadProofPhoto,
                    icon: const Icon(Icons.camera_alt, size: 16),
                    label: Text(_uploadingPhoto ? 'Mengunggah...' : 'Foto Bukti (${photos.length})'),
                  ),
                OutlinedButton(
                  onPressed: () => setState(() => _editingCustom = !_editingCustom),
                  child: Text(_editingCustom ? 'Tutup Edit' : 'Custom Order'),
                ),
              ],
            ),

            // Tombol Navigasi Google Maps 1-Klik (hanya untuk non-RIDE & jika alamat asli sudah diisi)
            if (_serviceType != 'RIDE' &&
                !(o['pickupAddress'] ?? '').toString().toLowerCase().contains('konfirmasi via wa') &&
                !(o['dropoffAddress'] ?? '').toString().toLowerCase().contains('konfirmasi via wa')) ...[
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => openGoogleMapsNav(
                        o['pickupLat'],
                        o['pickupLng'],
                        (o['pickupAddress'] ?? '').toString(),
                      ),
                      icon: const Icon(Icons.navigation, size: 16, color: GasTechColors.red),
                      label: Text(
                        _serviceType == 'SHOP'
                            ? 'Rute Toko'
                            : _serviceType == 'SEND'
                                ? 'Rute Pengirim'
                                : 'Rute Jemput',
                        style: const TextStyle(fontSize: 12),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => openGoogleMapsNav(
                        o['dropoffLat'],
                        o['dropoffLng'],
                        (o['dropoffAddress'] ?? '').toString(),
                      ),
                      icon: const Icon(Icons.flag, size: 16, color: GasTechColors.red),
                      label: Text(
                        _serviceType == 'SHOP'
                            ? 'Rute Antar'
                            : _serviceType == 'SEND'
                                ? 'Rute Penerima'
                                : 'Rute Tujuan',
                        style: const TextStyle(fontSize: 12),
                      ),
                    ),
                  ),
                ],
              ),
            ],

            if (_editingCustom) ...[
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  border: Border.all(color: GasTechColors.red.withValues(alpha: 0.4)),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Detail Custom Order (sinkron ke Admin)',
                        style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                    const SizedBox(height: 10),
                    const Text('Layanan',
                        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600)),
                    const SizedBox(height: 4),
                    DropdownButtonFormField<String>(
                      value: _serviceType,
                      decoration: const InputDecoration(
                        isDense: true,
                      ),
                      items: const [
                        DropdownMenuItem(value: 'RIDE', child: Text('Ojek / Antar Penumpang')),
                        DropdownMenuItem(value: 'SEND', child: Text('Kirim Barang')),
                        DropdownMenuItem(value: 'SHOP', child: Text('Jastip / Titip Beli')),
                        DropdownMenuItem(value: 'CHARTER', child: Text('Carteran / Antar Jemput Sekolah')),
                      ],
                      onChanged: (v) => setState(() {
                        _serviceType = v ?? 'RIDE';
                        if (_serviceType == 'SHOP' && _shopItems.isEmpty) {
                          _shopItems.add(_ShopItemInput());
                        }
                      }),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      _serviceType == 'SHOP'
                          ? 'Lokasi Beli / Toko / Warung'
                          : _serviceType == 'SEND'
                              ? 'Alamat Ambil Barang / Pengirim'
                              : _serviceType == 'CHARTER'
                                  ? 'Alamat Jemput (Rumah)'
                                  : 'Titik Jemput Penumpang',
                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                    ),
                    const SizedBox(height: 4),
                    TextField(
                      controller: _pickupCtrl,
                      decoration: const InputDecoration(
                        hintText: 'Masukkan alamat...',
                        isDense: true,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      _serviceType == 'SHOP'
                          ? 'Alamat Antar Pelanggan'
                          : _serviceType == 'SEND'
                              ? 'Alamat Penerima Barang'
                              : _serviceType == 'CHARTER'
                                  ? 'Alamat Tujuan (Sekolah / Lokasi)'
                                  : 'Alamat Tujuan Penumpang',
                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                    ),
                    const SizedBox(height: 4),
                    TextField(
                      controller: _dropoffCtrl,
                      decoration: const InputDecoration(
                        hintText: 'Masukkan alamat tujuan...',
                        isDense: true,
                      ),
                    ),
                    if (_serviceType == 'SHOP') ...[
                      const SizedBox(height: 10),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text(
                            'Daftar Pesanan Pelanggan',
                            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12),
                          ),
                          TextButton.icon(
                            onPressed: () => setState(() => _shopItems.add(_ShopItemInput())),
                            icon: const Icon(Icons.add_circle_outline, size: 16),
                            label: const Text('Tambah Item', style: TextStyle(fontSize: 11)),
                            style: TextButton.styleFrom(
                              foregroundColor: GasTechColors.red,
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                              minimumSize: Size.zero,
                              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      for (var i = 0; i < _shopItems.length; i++) ...[
                        Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: Row(
                            children: [
                              Expanded(
                                flex: 5,
                                child: TextField(
                                  controller: _shopItems[i].nameCtrl,
                                  decoration: InputDecoration(
                                    hintText: 'Pesanan ${i + 1} (mis. Nasi Goreng)',
                                    isDense: true,
                                    contentPadding:
                                        const EdgeInsets.symmetric(horizontal: 8, vertical: 9),
                                  ),
                                  style: const TextStyle(fontSize: 12),
                                ),
                              ),
                              const SizedBox(width: 4),
                              Expanded(
                                flex: 2,
                                child: TextField(
                                  controller: _shopItems[i].qtyCtrl,
                                  keyboardType: TextInputType.number,
                                  onChanged: (_) => setState(_recalcShoppingFromItems),
                                  decoration: const InputDecoration(
                                    hintText: 'Qty',
                                    isDense: true,
                                    contentPadding:
                                        EdgeInsets.symmetric(horizontal: 6, vertical: 9),
                                  ),
                                  style: const TextStyle(fontSize: 12),
                                ),
                              ),
                              const SizedBox(width: 4),
                              Expanded(
                                flex: 3,
                                child: TextField(
                                  controller: _shopItems[i].priceCtrl,
                                  keyboardType: TextInputType.number,
                                  onChanged: (_) => setState(_recalcShoppingFromItems),
                                  decoration: const InputDecoration(
                                    hintText: 'Harga Rp',
                                    isDense: true,
                                    contentPadding:
                                        EdgeInsets.symmetric(horizontal: 6, vertical: 9),
                                  ),
                                  style: const TextStyle(fontSize: 12),
                                ),
                              ),
                              if (_shopItems.length > 1)
                                IconButton(
                                  icon: const Icon(Icons.close, size: 16, color: GasTechColors.red),
                                  padding: const EdgeInsets.all(2),
                                  constraints: const BoxConstraints(),
                                  onPressed: () {
                                    setState(() {
                                      _shopItems[i].dispose();
                                      _shopItems.removeAt(i);
                                      _recalcShoppingFromItems();
                                    });
                                  },
                                ),
                            ],
                          ),
                        ),
                      ],
                    ],
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text('Ongkos (Rp)',
                                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600)),
                              const SizedBox(height: 4),
                              TextField(
                                controller: _fareCtrl,
                                keyboardType: TextInputType.number,
                                decoration: const InputDecoration(
                                  hintText: '10000',
                                  isDense: true,
                                ),
                              ),
                            ],
                          ),
                        ),
                        if (_serviceType == 'SHOP') ...[
                          const SizedBox(width: 8),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Text('Total Belanja (Rp)',
                                    style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600)),
                                const SizedBox(height: 4),
                                TextField(
                                  controller: _shoppingCtrl,
                                  keyboardType: TextInputType.number,
                                  decoration: const InputDecoration(
                                    hintText: '0',
                                    isDense: true,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ],
                    ),
                    const SizedBox(height: 10),
                    Text(
                      _serviceType == 'SHOP'
                          ? 'Catatan Belanja (pedas, merek, dll.)'
                          : _serviceType == 'SEND'
                              ? 'Detail Barang & Penerima'
                              : _serviceType == 'CHARTER'
                                  ? 'Catatan Carteran (nama anak, jam, dll.)'
                                  : 'Catatan Penumpang (patokan, dll.)',
                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                    ),
                    const SizedBox(height: 4),
                    TextField(
                      controller: _noteCtrl,
                      maxLines: 2,
                      decoration: const InputDecoration(
                        hintText: 'Tulis catatan tambahan...',
                        isDense: true,
                      ),
                    ),
                    const SizedBox(height: 8),
                    ElevatedButton(
                      onPressed: _busy ? null : _saveCustomDetails,
                      child: const Text('Simpan Detail Order'),
                    ),
                  ],
                ),
              ),
            ],

            const SizedBox(height: 8),
            Text(
              '${_serviceType == 'SHOP' ? 'Beli di' : _serviceType == 'SEND' ? 'Ambil di' : 'Jemput'}: ${o['pickupAddress'] ?? '-'}',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            Text(
              '${_serviceType == 'SHOP' ? 'Antar ke' : _serviceType == 'SEND' ? 'Kirim ke' : 'Tujuan'}: ${o['dropoffAddress'] ?? '-'}',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            if ((o['note'] ?? '').toString().isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text('Catatan: ${o['note']}', style: const TextStyle(fontSize: 12)),
              ),
            if (items.isNotEmpty) ...[
              const SizedBox(height: 8),
              const Text('Checklist Belanja Jastip:',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
              ...items.asMap().entries.map((entry) {
                final i = entry.key;
                final it = entry.value as Map;
                final checked = _checkedItems.contains(i);
                return CheckboxListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  activeColor: GasTechColors.red,
                  value: checked,
                  onChanged: (v) => setState(() {
                    if (v == true) {
                      _checkedItems.add(i);
                    } else {
                      _checkedItems.remove(i);
                    }
                  }),
                  title: Text(
                    '${it['name']} x${it['qty']} (Rp${it['estPrice'] ?? 0})',
                    style: TextStyle(
                      fontSize: 13,
                      decoration: checked ? TextDecoration.lineThrough : null,
                    ),
                  ),
                );
              }),
            ],
            const Divider(height: 20),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  isPaid ? 'SUDAH LUNAS (Bayar Awal)' : 'Tagih Pelanggan:',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    color: isPaid ? Colors.green.shade600 : GasTechColors.red,
                  ),
                ),
                Text(
                  'Rp$amount',
                  style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                ),
              ],
            ),
            const SizedBox(height: 12),
            if (status == 'WAITING_PAYMENT')
              const Text(
                'Menunggu admin mengonfirmasi pembayaran QRIS awal sebelum berangkat.',
                style: TextStyle(fontSize: 12, color: Colors.orange),
              )
            else if (nextStatus != null)
              ElevatedButton(
                onPressed: _busy ? null : () => _advanceStatus(nextStatus),
                child: Text(nextActionLabelFor(status, _serviceType)),
              )
            else if (status == 'ARRIVED') ...[
              if (!isPaid) ...[
                const Text('Pilih metode bayar pelanggan:',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                const SizedBox(height: 6),
                Row(
                  children: [
                    Expanded(
                      child: ChoiceChip(
                        label: const Center(child: Text('CASH')),
                        selected: _selectedMethod == 'CASH',
                        onSelected: (_) => setState(() => _selectedMethod = 'CASH'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: ChoiceChip(
                        label: const Center(child: Text('QRIS')),
                        selected: _selectedMethod == 'QRIS',
                        onSelected: (_) => setState(() => _selectedMethod = 'QRIS'),
                      ),
                    ),
                  ],
                ),
                if (_selectedMethod == 'QRIS') ...[
                  Builder(
                    builder: (_) {
                      final personalQris = courierAvatarProvider(widget.courierQrisUrl);
                      final showPersonal = personalQris != null && !_useBackupAdminQris;
                      if (showPersonal) {
                        return Padding(
                          padding: const EdgeInsets.only(top: 10),
                          child: Column(
                            children: [
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                decoration: BoxDecoration(
                                  color: Colors.green.shade100,
                                  borderRadius: BorderRadius.circular(20),
                                ),
                                child: Text(
                                  'QRIS Pribadi Kurir • Komisi dipotong dari saldo',
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.bold,
                                    color: Colors.green.shade800,
                                  ),
                                ),
                              ),
                              const SizedBox(height: 8),
                              Center(
                                child: ClipRRect(
                                  borderRadius: BorderRadius.circular(10),
                                  child: Image(image: personalQris, height: 220, fit: BoxFit.contain),
                                ),
                              ),
                              const SizedBox(height: 6),
                              TextButton.icon(
                                onPressed: () => setState(() => _useBackupAdminQris = true),
                                icon: const Icon(Icons.swap_horiz, size: 16, color: GasTechColors.red),
                                label: const Text(
                                  'QRIS bermasalah? Pakai QRIS Cadangan GasTech',
                                  style: TextStyle(fontSize: 11, color: GasTechColors.red),
                                ),
                              ),
                            ],
                          ),
                        );
                      }
                      return Padding(
                        padding: const EdgeInsets.only(top: 10),
                        child: Column(
                          children: [
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                              decoration: BoxDecoration(
                                color: GasTechColors.red.withValues(alpha: 0.14),
                                borderRadius: BorderRadius.circular(20),
                              ),
                              child: const Text(
                                'QRIS Cadangan GasTech Kurir Nunukan',
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.bold,
                                  color: GasTechColors.red,
                                ),
                              ),
                            ),
                            const SizedBox(height: 8),
                            Center(
                              child: _buildAdminQrisImage(url: widget.adminQrisUrl, height: 240),
                            ),
                            if (personalQris != null) ...[
                              const SizedBox(height: 4),
                              TextButton.icon(
                                onPressed: () => setState(() => _useBackupAdminQris = false),
                                icon: const Icon(Icons.swap_horiz, size: 16),
                                label: const Text(
                                  'Kembali ke QRIS Pribadi Kurir',
                                  style: TextStyle(fontSize: 11),
                                ),
                              ),
                            ],
                          ],
                        ),
                      );
                    },
                  ),
                ],
                const SizedBox(height: 12),
              ],
              ElevatedButton(
                onPressed: _busy ? null : _markPaidAndComplete,
                child: Text(isPaid ? 'SELESAIKAN ORDER' : 'SUDAH BAYAR ($_selectedMethod) & SELESAI'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
