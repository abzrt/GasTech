import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'theme.dart';

class CourierChatScreen extends StatefulWidget {
  const CourierChatScreen({
    super.key,
    required this.uid,
    required this.courierName,
    this.courierPhotoUrl,
  });

  final String uid;
  final String courierName;
  final String? courierPhotoUrl;

  @override
  State<CourierChatScreen> createState() => _CourierChatScreenState();
}

class _CourierChatScreenState extends State<CourierChatScreen> {
  late final Stream<QuerySnapshot<Map<String, dynamic>>> _msgStream;
  final _textCtrl = TextEditingController();
  final _scrollCtrl = ScrollController();
  bool _sending = false;

  DocumentReference<Map<String, dynamic>> get _roomRef =>
      FirebaseFirestore.instance.collection('courierChats').doc(widget.uid);

  @override
  void initState() {
    super.initState();
    _msgStream = _roomRef.collection('messages').orderBy('createdAt', descending: false).snapshots();
    _markRead();
  }

  @override
  void dispose() {
    _textCtrl.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  Future<void> _markRead() async {
    try {
      final snap = await _roomRef.get();
      if (snap.exists && ((snap.data()?['unreadByCourier'] ?? 0) as num) > 0) {
        await _roomRef.update({
          'unreadByCourier': 0,
          'updatedAt': FieldValue.serverTimestamp(),
        });
      }
    } catch (_) {}
  }

  Future<void> _send() async {
    final text = _textCtrl.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    final messenger = ScaffoldMessenger.of(context);
    try {
      await _roomRef.collection('messages').add({
        'senderId': widget.uid,
        'senderRole': 'COURIER',
        'senderName': widget.courierName,
        'text': text,
        'createdAt': FieldValue.serverTimestamp(),
      });

      final snap = await _roomRef.get();
      final prevAdminUnread =
          snap.exists ? ((snap.data()?['unreadByAdmin'] ?? 0) as num).toInt() : 0;

      final validPhoto = (widget.courierPhotoUrl != null &&
              (widget.courierPhotoUrl!.startsWith('http') ||
                  widget.courierPhotoUrl!.startsWith('data:image/')))
          ? widget.courierPhotoUrl
          : null;

      await _roomRef.set({
        'courierId': widget.uid,
        'courierName': widget.courierName,
        'courierPhotoUrl': validPhoto,
        'lastMessage': text,
        'lastSenderRole': 'COURIER',
        'unreadByAdmin': prevAdminUnread + 1,
        'unreadByCourier': 0,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));

      _textCtrl.clear();
      _scrollToBottom();
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text('Gagal mengirim pesan: $e')));
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollCtrl.hasClients) {
        _scrollCtrl.animateTo(
          _scrollCtrl.position.maxScrollExtent,
          duration: const Duration(milliseconds: 250),
          curve: Curves.easeOut,
        );
      }
    });
  }

  String _formatClock(Timestamp? ts) {
    if (ts == null) return '';
    final dt = ts.toDate();
    final h = dt.hour.toString().padLeft(2, '0');
    final m = dt.minute.toString().padLeft(2, '0');
    return '$h:$m';
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(
        title: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Chat Admin GasTech', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
            Text('Pesan dua arah realtime', style: TextStyle(fontSize: 11, color: Colors.white70)),
          ],
        ),
      ),
      body: Column(
        children: [
          Expanded(
            child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
              stream: _msgStream,
              builder: (context, snap) {
                if (snap.connectionState == ConnectionState.waiting && !snap.hasData) {
                  return const Center(child: CircularProgressIndicator(color: GasTechColors.red));
                }
                final docs = snap.data?.docs ?? [];
                if (docs.isNotEmpty) {
                  _markRead();
                  _scrollToBottom();
                }

                if (docs.isEmpty) {
                  return Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.chat_bubble_outline, size: 52, color: Colors.grey.shade400),
                          const SizedBox(height: 10),
                          Text(
                            'Belum ada percakapan.\nTulis pesan ke Admin GasTech di bawah.',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: Colors.grey.shade600, fontSize: 13),
                          ),
                        ],
                      ),
                    ),
                  );
                }

                return ListView.builder(
                  controller: _scrollCtrl,
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
                  itemCount: docs.length,
                  itemBuilder: (context, i) {
                    final m = docs[i].data();
                    final isCourier = m['senderRole'] == 'COURIER';
                    final ts = m['createdAt'] as Timestamp?;

                    return Align(
                      alignment: isCourier ? Alignment.centerRight : Alignment.centerLeft,
                      child: Container(
                        constraints: BoxConstraints(
                          maxWidth: MediaQuery.of(context).size.width * 0.78,
                        ),
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                        decoration: BoxDecoration(
                          color: isCourier
                              ? GasTechColors.red
                              : (isDark ? GasTechColors.darkCard : Colors.white),
                          borderRadius: BorderRadius.only(
                            topLeft: const Radius.circular(16),
                            topRight: const Radius.circular(16),
                            bottomLeft: Radius.circular(isCourier ? 16 : 4),
                            bottomRight: Radius.circular(isCourier ? 4 : 16),
                          ),
                          border: isCourier
                              ? null
                              : Border.all(
                                  color: isDark ? Colors.white12 : Colors.grey.shade300,
                                ),
                        ),
                        child: Column(
                          crossAxisAlignment:
                              isCourier ? CrossAxisAlignment.end : CrossAxisAlignment.start,
                          children: [
                            if (!isCourier)
                              Padding(
                                padding: const EdgeInsets.only(bottom: 3),
                                child: Text(
                                  (m['senderName'] ?? 'Admin GasTech').toString(),
                                  style: const TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.bold,
                                    color: GasTechColors.red,
                                  ),
                                ),
                              ),
                            Text(
                              (m['text'] ?? '').toString(),
                              style: TextStyle(
                                fontSize: 14,
                                height: 1.35,
                                color: isCourier
                                    ? Colors.white
                                    : (isDark ? Colors.white : GasTechColors.black),
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              _formatClock(ts),
                              style: TextStyle(
                                fontSize: 10,
                                color: isCourier ? Colors.white70 : Colors.grey.shade500,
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

          // Input pesan bawah
          SafeArea(
            top: false,
            child: Container(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
              decoration: BoxDecoration(
                color: isDark ? GasTechColors.darkCard : Colors.white,
                border: Border(
                  top: BorderSide(color: isDark ? Colors.white12 : Colors.grey.shade200),
                ),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _textCtrl,
                      maxLength: 1000,
                      maxLines: 3,
                      minLines: 1,
                      textInputAction: TextInputAction.send,
                      onSubmitted: (_) => _send(),
                      decoration: InputDecoration(
                        counterText: '',
                        hintText: 'Tulis balasan ke Admin...',
                        filled: true,
                        fillColor: isDark ? GasTechColors.darkBg : GasTechColors.surface,
                        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(22),
                          borderSide: BorderSide.none,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Material(
                    color: GasTechColors.red,
                    shape: const CircleBorder(),
                    child: InkWell(
                      customBorder: const CircleBorder(),
                      onTap: _sending ? null : _send,
                      child: Padding(
                        padding: const EdgeInsets.all(11),
                        child: _sending
                            ? const SizedBox(
                                width: 20,
                                height: 20,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: Colors.white,
                                ),
                              )
                            : const Icon(Icons.send_rounded, color: Colors.white, size: 20),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
