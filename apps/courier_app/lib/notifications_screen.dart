import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'theme.dart';

class CourierBroadcastItem {
  const CourierBroadcastItem({
    required this.id,
    required this.category,
    required this.title,
    required this.message,
    required this.createdAt,
    this.targetAreaName,
    this.targetCourierName,
  });

  final String id;
  final String category;
  final String title;
  final String message;
  final DateTime? createdAt;
  final String? targetAreaName;
  final String? targetCourierName;

  static List<CourierBroadcastItem> filterForCourier(
    List<QueryDocumentSnapshot<Map<String, dynamic>>> docs, {
    required String uid,
    required String? areaId,
  }) {
    final result = <CourierBroadcastItem>[];
    for (final d in docs) {
      final data = d.data();
      if (data['audience'] != 'COURIER' || data['active'] != true) continue;
      final targetCourier = data['targetCourierId']?.toString();
      if (targetCourier != null && targetCourier.isNotEmpty && targetCourier != uid) {
        continue;
      }
      final targetArea = data['targetAreaId']?.toString();
      if (targetArea != null && targetArea.isNotEmpty && targetArea != areaId) {
        continue;
      }
      final ts = data['createdAt'] as Timestamp?;
      result.add(
        CourierBroadcastItem(
          id: d.id,
          category: (data['category'] ?? 'INFO').toString(),
          title: (data['title'] ?? 'Pemberitahuan').toString(),
          message: (data['message'] ?? '').toString(),
          createdAt: ts?.toDate(),
          targetAreaName: data['targetAreaName']?.toString(),
          targetCourierName: data['targetCourierName']?.toString(),
        ),
      );
    }
    result.sort((a, b) {
      final da = a.createdAt ?? DateTime.fromMillisecondsSinceEpoch(0);
      final db = b.createdAt ?? DateTime.fromMillisecondsSinceEpoch(0);
      return db.compareTo(da);
    });
    return result;
  }
}

class NotificationsScreen extends StatelessWidget {
  const NotificationsScreen({
    super.key,
    required this.items,
    required this.readIds,
    required this.onMarkRead,
    required this.onMarkAllRead,
  });

  final List<CourierBroadcastItem> items;
  final Set<String> readIds;
  final ValueChanged<String> onMarkRead;
  final VoidCallback onMarkAllRead;

  String _formatDate(DateTime? dt) {
    if (dt == null) return 'Baru saja';
    final d = dt.day.toString().padLeft(2, '0');
    final m = dt.month.toString().padLeft(2, '0');
    final h = dt.hour.toString().padLeft(2, '0');
    final min = dt.minute.toString().padLeft(2, '0');
    return '$d/$m/${dt.year} • $h:$min';
  }

  Color _catColor(String cat) {
    switch (cat) {
      case 'PENTING':
        return GasTechColors.red;
      case 'PROMO':
        return Colors.orange.shade700;
      default:
        return Colors.blue.shade700;
    }
  }

  String _catLabel(String cat) {
    switch (cat) {
      case 'PENTING':
        return 'PENTING';
      case 'PROMO':
        return 'PROMO';
      default:
        return 'INFO';
    }
  }

  @override
  Widget build(BuildContext context) {
    final unreadCount = items.where((i) => !readIds.contains(i.id)).length;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Pemberitahuan Admin'),
        actions: [
          if (unreadCount > 0)
            TextButton(
              onPressed: onMarkAllRead,
              child: const Text(
                'Tandai Dibaca',
                style: TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.bold),
              ),
            ),
        ],
      ),
      body: items.isEmpty
          ? const Center(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.notifications_none, size: 56, color: Colors.grey),
                    SizedBox(height: 10),
                    Text(
                      'Belum ada pemberitahuan dari admin.',
                      style: TextStyle(color: Colors.grey),
                    ),
                  ],
                ),
              ),
            )
          : ListView.builder(
              padding: const EdgeInsets.all(16),
              itemCount: items.length,
              itemBuilder: (context, i) {
                final item = items[i];
                final isUnread = !readIds.contains(item.id);
                final color = _catColor(item.category);

                return Card(
                  margin: const EdgeInsets.only(bottom: 12),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                    side: isUnread
                        ? BorderSide(color: color.withValues(alpha: 0.7), width: 1.5)
                        : BorderSide.none,
                  ),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(12),
                    onTap: () => onMarkRead(item.id),
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                decoration: BoxDecoration(
                                  color: color.withValues(alpha: 0.14),
                                  borderRadius: BorderRadius.circular(20),
                                ),
                                child: Text(
                                  _catLabel(item.category),
                                  style: TextStyle(
                                    color: color,
                                    fontSize: 10,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                              ),
                              if (item.targetCourierName != null &&
                                  item.targetCourierName!.isNotEmpty) ...[
                                const SizedBox(width: 6),
                                const Text(
                                  '• Khusus Anda',
                                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                                ),
                              ] else if (item.targetAreaName != null &&
                                  item.targetAreaName!.isNotEmpty) ...[
                                const SizedBox(width: 6),
                                Text(
                                  '• ${item.targetAreaName}',
                                  style: const TextStyle(fontSize: 11),
                                ),
                              ],
                              const Spacer(),
                              if (isUnread)
                                Container(
                                  width: 8,
                                  height: 8,
                                  decoration: const BoxDecoration(
                                    color: GasTechColors.red,
                                    shape: BoxShape.circle,
                                  ),
                                ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Text(
                            item.title,
                            style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold),
                          ),
                          const SizedBox(height: 6),
                          Text(item.message, style: const TextStyle(fontSize: 13, height: 1.4)),
                          const SizedBox(height: 10),
                          Text(
                            _formatDate(item.createdAt),
                            style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              },
            ),
    );
  }
}
