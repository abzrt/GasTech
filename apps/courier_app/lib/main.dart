import 'dart:async';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'theme.dart';
import 'updater.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp();
  runApp(const GasTechCourierApp());
}

/// Normalisasi nomor HP Indonesia -> 628xxxx@kurir.gastech.my.id
String phoneToEmail(String raw) {
  var p = raw.replaceAll(RegExp(r'[^0-9]'), '');
  if (p.startsWith('0')) {
    p = '62${p.substring(1)}';
  } else if (p.startsWith('8')) {
    p = '62$p';
  }
  return '$p@kurir.gastech.my.id';
}

const _statusFlow = ['ACCEPTED', 'AT_PICKUP', 'ON_TRIP', 'ARRIVED'];
const _statusLabel = {
  'WAITING_PAYMENT': 'Menunggu Bayar Awal',
  'SEARCHING': 'Menunggu',
  'ACCEPTED': 'Menuju Jemput',
  'AT_PICKUP': 'Tiba di Jemput',
  'ON_TRIP': 'Dalam Perjalanan',
  'ARRIVED': 'Sampai Tujuan',
  'COMPLETED': 'Selesai',
  'CANCELLED': 'Dibatalkan',
};

const _nextActionLabel = {
  'ACCEPTED': 'Tiba di Titik Jemput',
  'AT_PICKUP': 'Mulai Pengantaran',
  'ON_TRIP': 'Sampai di Tujuan',
};

class GasTechCourierApp extends StatelessWidget {
  const GasTechCourierApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'GasTech Kurir',
      debugShowCheckedModeBanner: false,
      theme: buildGasTechTheme(),
      home: StreamBuilder<User?>(
        stream: FirebaseAuth.instance.authStateChanges(),
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const Scaffold(
              backgroundColor: GasTechColors.red,
              body: Center(
                child: Text(
                  'GasTech Kurir',
                  style: TextStyle(color: Colors.white, fontSize: 28, fontWeight: FontWeight.bold),
                ),
              ),
            );
          }
          return snap.data != null ? HomeScreen(uid: snap.data!.uid) : const LoginScreen();
        },
      ),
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
    return Scaffold(
      backgroundColor: GasTechColors.black,
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Card(
            color: GasTechColors.white,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(14),
                    child: Image.asset('assets/logo.jpg', width: 72, height: 72, fit: BoxFit.cover),
                  ),
                  const SizedBox(height: 12),
                  RichText(
                    text: const TextSpan(
                      style: TextStyle(fontSize: 28, fontWeight: FontWeight.w800),
                      children: [
                        TextSpan(text: 'Gas', style: TextStyle(color: GasTechColors.black)),
                        TextSpan(text: 'Tech', style: TextStyle(color: GasTechColors.red)),
                      ],
                    ),
                  ),
                  const SizedBox(height: 4),
                  const Text('Aplikasi Kurir • gastech.my.id',
                      style: TextStyle(fontSize: 12, color: Colors.black54)),
                  const SizedBox(height: 24),
                  TextField(
                    controller: _phoneCtrl,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Nomor HP',
                      hintText: '0812xxxxxxxx',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _passCtrl,
                    obscureText: true,
                    decoration: const InputDecoration(
                      labelText: 'Password',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 12),
                    Text(_error!, style: const TextStyle(color: GasTechColors.red, fontSize: 12)),
                  ],
                  const SizedBox(height: 18),
                  ElevatedButton(
                    onPressed: _busy ? null : _login,
                    child: Text(_busy ? 'Memproses...' : 'Masuk'),
                  ),
                ],
              ),
            ),
          ),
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
  int _tabIndex = 0;
  StreamSubscription<Position>? _gpsSub;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      AppUpdater.checkAndPrompt(context, silentIfLatest: true);
    });
  }

  @override
  void dispose() {
    _gpsSub?.cancel();
    super.dispose();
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

      _gpsSub = Geolocator.getPositionStream(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          distanceFilter: 15,
        ),
      ).listen((pos) {
        docRef.update({
          'lastLat': pos.latitude,
          'lastLng': pos.longitude,
          'lastSeenAt': FieldValue.serverTimestamp(),
        });
      });
    } catch (_) {}
  }

  void _stopGpsStream() {
    _gpsSub?.cancel();
    _gpsSub = null;
  }

  @override
  Widget build(BuildContext context) {
    final docRef = FirebaseFirestore.instance.collection('couriers').doc(widget.uid);

    return Scaffold(
      appBar: AppBar(
        title: const Text('GasTech Kurir'),
        actions: [
          IconButton(
            onPressed: () => AppUpdater.checkAndPrompt(context, silentIfLatest: false),
            icon: const Icon(Icons.system_update),
            tooltip: 'Cek Update APK',
          ),
          IconButton(
            onPressed: () {
              _stopGpsStream();
              FirebaseAuth.instance.signOut();
            },
            icon: const Icon(Icons.logout),
            tooltip: 'Keluar',
          ),
        ],
      ),
      body: StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
        stream: docRef.snapshots(),
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator());
          }
          final data = snap.data?.data();
          if (data == null) {
            return const Center(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text('Profil kurir belum ditemukan. Hubungi admin GasTech.'),
              ),
            );
          }

          final isOnline = data['isOnline'] == true && data['status'] == 'ACTIVE';
          if (isOnline) {
            _startGpsStream(docRef);
          } else {
            _stopGpsStream();
          }

          return _tabIndex == 0
              ? _OrdersTab(uid: widget.uid, profile: data, docRef: docRef)
              : _WalletTab(uid: widget.uid, profile: data);
        },
      ),
      bottomNavigationBar: BottomNavigationBar(
        currentIndex: _tabIndex,
        selectedItemColor: GasTechColors.red,
        onTap: (i) => setState(() => _tabIndex = i),
        items: const [
          BottomNavigationBarItem(icon: Icon(Icons.delivery_dining), label: 'Order'),
          BottomNavigationBarItem(icon: Icon(Icons.account_balance_wallet), label: 'Dompet'),
        ],
      ),
    );
  }
}

class _OrdersTab extends StatelessWidget {
  const _OrdersTab({required this.uid, required this.profile, required this.docRef});
  final String uid;
  final Map<String, dynamic> profile;
  final DocumentReference<Map<String, dynamic>> docRef;

  @override
  Widget build(BuildContext context) {
    final isOnline = profile['isOnline'] == true;
    final active = profile['status'] == 'ACTIVE';
    final balance = profile['balance'] ?? 0;

    final ordersQuery = FirebaseFirestore.instance
        .collection('orders')
        .where('courierId', isEqualTo: uid)
        .orderBy('createdAt', descending: true)
        .limit(10);

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          color: GasTechColors.white,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        profile['name'] ?? '-',
                        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        '${profile['vehicleType'] == 'CAR' ? 'Mobil' : 'Motor'} • ${profile['plate'] ?? '-'}',
                        style: const TextStyle(color: Colors.black54),
                      ),
                    ],
                  ),
                ),
                Switch(
                  value: isOnline,
                  activeColor: GasTechColors.red,
                  onChanged: active
                      ? (val) => docRef.update({
                            'isOnline': val,
                            'lastSeenAt': FieldValue.serverTimestamp(),
                          })
                      : null,
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Card(
          color: GasTechColors.black,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Saldo Kurir', style: TextStyle(color: Colors.white70)),
                    const SizedBox(height: 4),
                    Text(
                      'Rp$balance',
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 24,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ],
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: isOnline ? Colors.green.shade700 : Colors.grey.shade800,
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Text(
                    isOnline ? 'ONLINE' : 'OFFLINE',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 12,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        const Text('Order Ditugaskan', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
        const SizedBox(height: 8),
        StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: ordersQuery.snapshots(),
          builder: (context, orderSnap) {
            if (orderSnap.connectionState == ConnectionState.waiting) {
              return const Center(child: CircularProgressIndicator());
            }
            final docs = orderSnap.data?.docs ?? [];
            final activeDocs = docs.where((d) {
              final st = d.data()['status'];
              return st != 'COMPLETED' && st != 'CANCELLED';
            }).toList();

            if (activeDocs.isEmpty) {
              return const Card(
                color: GasTechColors.white,
                child: Padding(
                  padding: EdgeInsets.all(20),
                  child: Text(
                    'Belum ada order aktif. Pastikan status ONLINE agar admin bisa mengirim order.',
                    style: TextStyle(color: Colors.black54),
                  ),
                ),
              );
            }

            return Column(
              children: activeDocs
                  .map((doc) => ActiveOrderCard(orderId: doc.id, order: doc.data(), uid: uid))
                  .toList(),
            );
          },
        ),
      ],
    );
  }
}

class _WalletTab extends StatefulWidget {
  const _WalletTab({required this.uid, required this.profile});
  final String uid;
  final Map<String, dynamic> profile;

  @override
  State<_WalletTab> createState() => _WalletTabState();
}

class _WalletTabState extends State<_WalletTab> {
  final _amountCtrl = TextEditingController();
  final _destCtrl = TextEditingController();
  bool _busy = false;
  String? _msg;

  Future<void> _requestWithdrawal(int balance) async {
    final amount = int.tryParse(_amountCtrl.text.trim()) ?? 0;
    final dest = _destCtrl.text.trim();
    if (amount < 10000) {
      setState(() => _msg = 'Minimal tarik saldo Rp10.000');
      return;
    }
    if (amount > balance) {
      setState(() => _msg = 'Saldo tidak mencukupi');
      return;
    }
    if (dest.isEmpty) {
      setState(() => _msg = 'Isi rekening bank / e-wallet tujuan');
      return;
    }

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
      _amountCtrl.clear();
      _destCtrl.clear();
      setState(() => _msg = 'Permintaan tarik saldo terkirim ke admin.');
    } catch (e) {
      setState(() => _msg = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final balance = (widget.profile['balance'] ?? 0) as int;
    final withdrawalsStream = FirebaseFirestore.instance
        .collection('withdrawals')
        .where('courierId', isEqualTo: widget.uid)
        .orderBy('createdAt', descending: true)
        .limit(10)
        .snapshots();
    final ledgerStream = FirebaseFirestore.instance
        .collection('ledger')
        .where('courierId', isEqualTo: widget.uid)
        .orderBy('createdAt', descending: true)
        .limit(20)
        .snapshots();

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          color: GasTechColors.black,
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Saldo Dapat Ditarik', style: TextStyle(color: Colors.white70)),
                const SizedBox(height: 6),
                Text(
                  'Rp$balance',
                  style: TextStyle(
                    color: balance < 0 ? Colors.red.shade300 : Colors.white,
                    fontSize: 28,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                if (balance < 0)
                  const Padding(
                    padding: EdgeInsets.only(top: 6),
                    child: Text(
                      'Saldo minus (komisi 2% dari order Cash). Silakan setor ke admin.',
                      style: TextStyle(color: Colors.amberAccent, fontSize: 12),
                    ),
                  ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          color: GasTechColors.white,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Ajukan Tarik Saldo',
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold)),
                const SizedBox(height: 10),
                TextField(
                  controller: _amountCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'Nominal (Rp)',
                    hintText: 'Contoh: 50000',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _destCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Bank / E-Wallet + No Rekening + Nama',
                    hintText: 'BRI 1234xxxx a.n. Budi / DANA 0812xxxx',
                    border: OutlineInputBorder(),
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
              return const Text('Belum ada riwayat penarikan.',
                  style: TextStyle(fontSize: 12, color: Colors.black54));
            }
            return Column(
              children: docs.map((d) {
                final w = d.data();
                return Card(
                  color: GasTechColors.white,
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
                            ? Colors.green.shade700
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
              return const Text('Belum ada mutasi saldo.',
                  style: TextStyle(fontSize: 12, color: Colors.black54));
            }
            return Column(
              children: docs.map((d) {
                final l = d.data();
                final amt = (l['amount'] ?? 0) as int;
                return Card(
                  color: GasTechColors.white,
                  child: ListTile(
                    title: Text(l['note'] ?? l['type'] ?? '-'),
                    trailing: Text(
                      '${amt >= 0 ? '+' : ''}Rp$amt',
                      style: TextStyle(
                        fontWeight: FontWeight.bold,
                        color: amt >= 0 ? Colors.green.shade700 : GasTechColors.red,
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
  });

  final String orderId;
  final Map<String, dynamic> order;
  final String uid;

  @override
  State<ActiveOrderCard> createState() => _ActiveOrderCardState();
}

class _ActiveOrderCardState extends State<ActiveOrderCard> {
  String _selectedMethod = 'CASH';
  bool _busy = false;

  Future<void> _advanceStatus(String nextStatus) async {
    setState(() => _busy = true);
    try {
      await FirebaseFirestore.instance.collection('orders').doc(widget.orderId).update({
        'status': nextStatus,
        'updatedAt': FieldValue.serverTimestamp(),
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _markPaidAndComplete() async {
    setState(() => _busy = true);
    try {
      final payment = Map<String, dynamic>.from(widget.order['payment'] ?? {});
      final alreadyPaid = payment['status'] == 'PAID';

      if (!alreadyPaid) {
        payment['status'] = 'PAID';
        payment['method'] = _selectedMethod;
        payment['markedBy'] = 'courier:${widget.uid}';
        payment['paidAt'] = Timestamp.now();
      }

      await FirebaseFirestore.instance.collection('orders').doc(widget.orderId).update({
        'status': 'COMPLETED',
        'payment': payment,
        'completedAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });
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

    final idx = _statusFlow.indexOf(status);
    final nextStatus = (idx >= 0 && idx < _statusFlow.length - 1) ? _statusFlow[idx + 1] : null;

    return Card(
      color: GasTechColors.white,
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
                    _statusLabel[status] ?? status,
                    style: const TextStyle(color: Colors.white, fontSize: 11),
                  ),
                  backgroundColor: GasTechColors.black,
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text('Pelanggan: ${o['customerName'] ?? '-'} (${o['customerWa'] ?? '-'})'),
            const SizedBox(height: 6),
            Text('Jemput: ${o['pickupAddress'] ?? '-'}',
                style: const TextStyle(fontWeight: FontWeight.w600)),
            Text('Tujuan: ${o['dropoffAddress'] ?? '-'}',
                style: const TextStyle(fontWeight: FontWeight.w600)),
            if (items.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(
                'Titip Beli: ${items.map((e) => '${e['name']} x${e['qty']}').join(', ')}',
                style: const TextStyle(fontSize: 13, color: Colors.black87),
              ),
            ],
            const Divider(height: 20),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  isPaid ? 'SUDAH LUNAS (Bayar Awal)' : 'Tagih Pelanggan:',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    color: isPaid ? Colors.green.shade700 : GasTechColors.red,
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
                child: Text(_nextActionLabel[status] ?? 'Lanjutkan'),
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
                if (_selectedMethod == 'QRIS')
                  StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
                    stream: FirebaseFirestore.instance.collection('settings').doc('app').snapshots(),
                    builder: (context, snap) {
                      final url = (snap.data?.data()?['qrisImageUrl'] ?? '') as String;
                      if (url.isEmpty) {
                        return const Padding(
                          padding: EdgeInsets.only(top: 8),
                          child: Text(
                            'URL gambar QRIS belum diatur di menu Pengaturan admin.',
                            style: TextStyle(fontSize: 11, color: Colors.black54),
                          ),
                        );
                      }
                      return Padding(
                        padding: const EdgeInsets.only(top: 10),
                        child: Center(
                          child: Image.network(url, height: 220, fit: BoxFit.contain),
                        ),
                      );
                    },
                  ),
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
