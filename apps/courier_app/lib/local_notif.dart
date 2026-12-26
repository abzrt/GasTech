import 'dart:typed_data';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

class LocalNotifService {
  static final FlutterLocalNotificationsPlugin _plugin = FlutterLocalNotificationsPlugin();
  static bool _initialized = false;
  static final Int64List _urgentVibration = Int64List.fromList([0, 600, 250, 600, 250, 800]);

  static Future<void> init() async {
    if (_initialized) return;
    const androidInit = AndroidInitializationSettings('@mipmap/ic_launcher');
    const settings = InitializationSettings(android: androidInit);
    await _plugin.initialize(settings);

    final androidPlugin =
        _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    if (androidPlugin != null) {
      await androidPlugin.createNotificationChannel(
        AndroidNotificationChannel(
          'gastech_orders_urgent',
          'Orderan Masuk GasTech (Prioritas)',
          description: 'Notifikasi suara lantang & getar kuat saat ada orderan baru masuk',
          importance: Importance.max,
          playSound: true,
          enableVibration: true,
          vibrationPattern: _urgentVibration,
          audioAttributesUsage: AudioAttributesUsage.notificationRingtone,
        ),
      );
      await androidPlugin.createNotificationChannel(
        const AndroidNotificationChannel(
          'gastech_broadcasts',
          'Pemberitahuan Admin GasTech',
          description: 'Info, promo, dan pengumuman penting dari admin GasTech',
          importance: Importance.high,
          playSound: true,
          enableVibration: true,
        ),
      );
    }
    _initialized = true;
  }

  static Future<void> showOrderAlert({
    required String orderCode,
    required String title,
    required String body,
  }) async {
    try {
      await init();
      await _plugin.show(
        orderCode.hashCode & 0x7fffffff,
        title,
        body,
        NotificationDetails(
          android: AndroidNotificationDetails(
            'gastech_orders_urgent',
            'Orderan Masuk GasTech (Prioritas)',
            channelDescription: 'Notifikasi suara lantang & getar kuat saat ada orderan baru masuk',
            importance: Importance.max,
            priority: Priority.max,
            playSound: true,
            enableVibration: true,
            vibrationPattern: _urgentVibration,
            audioAttributesUsage: AudioAttributesUsage.notificationRingtone,
            visibility: NotificationVisibility.public,
            category: AndroidNotificationCategory.call,
            ticker: 'Orderan baru masuk GasTech!',
          ),
        ),
      );
    } catch (_) {}
  }

  static Future<void> showBroadcastAlert({
    required String id,
    required String title,
    required String body,
  }) async {
    try {
      await init();
      await _plugin.show(
        id.hashCode & 0x7fffffff,
        title,
        body,
        const NotificationDetails(
          android: AndroidNotificationDetails(
            'gastech_broadcasts',
            'Pemberitahuan Admin GasTech',
            channelDescription: 'Info, promo, dan pengumuman penting dari admin GasTech',
            importance: Importance.high,
            priority: Priority.high,
            playSound: true,
            enableVibration: true,
            visibility: NotificationVisibility.public,
          ),
        ),
      );
    } catch (_) {}
  }

  static Future<void> showChatAlert({
    required String title,
    required String body,
  }) async {
    try {
      await init();
      await _plugin.show(
        99001,
        title,
        body,
        const NotificationDetails(
          android: AndroidNotificationDetails(
            'gastech_broadcasts',
            'Pemberitahuan Admin GasTech',
            channelDescription: 'Pesan chat realtime dari admin GasTech',
            importance: Importance.max,
            priority: Priority.max,
            playSound: true,
            enableVibration: true,
            visibility: NotificationVisibility.public,
          ),
        ),
      );
    } catch (_) {}
  }
}
