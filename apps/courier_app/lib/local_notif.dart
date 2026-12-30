import 'dart:typed_data';
import 'dart:ui' show Color;
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

class LocalNotifService {
  static final FlutterLocalNotificationsPlugin _plugin = FlutterLocalNotificationsPlugin();
  static bool _initialized = false;
  static final Int64List _urgentVibration = Int64List.fromList([0, 600, 250, 600, 250, 800]);
  static final Int64List _chatVibration = Int64List.fromList([0, 280, 140, 280]);
  static void Function(String payload)? onTapPayload;

  static Future<void> init() async {
    if (_initialized) return;
    const androidInit = AndroidInitializationSettings('ic_stat_gastech');
    const settings = InitializationSettings(android: androidInit);
    await _plugin.initialize(
      settings,
      onDidReceiveNotificationResponse: (resp) {
        final payload = resp.payload;
        if (payload != null && payload.isNotEmpty) {
          onTapPayload?.call(payload);
        }
      },
    );

    final androidPlugin =
        _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    if (androidPlugin != null) {
      await androidPlugin.createNotificationChannel(
        AndroidNotificationChannel(
          'gastech_orders_sound_v3',
          'Orderan Masuk GasTech (Bunyi & Mengambang)',
          description: 'Notifikasi mengambang dengan bunyi chime & getar saat ada orderan baru masuk',
          importance: Importance.max,
          playSound: true,
          sound: const RawResourceAndroidNotificationSound('gastech_notif'),
          enableVibration: true,
          enableLights: true,
          ledColor: const Color(0xFFD32F2F),
          vibrationPattern: _urgentVibration,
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
      await androidPlugin.createNotificationChannel(
        AndroidNotificationChannel(
          'gastech_chat_sound_v3',
          'Chat Admin GasTech (Bunyi & Mengambang)',
          description: 'Notifikasi mengambang dengan bunyi chime saat ada pesan chat baru dari Admin',
          importance: Importance.max,
          playSound: true,
          sound: const RawResourceAndroidNotificationSound('gastech_notif'),
          enableVibration: true,
          enableLights: true,
          ledColor: const Color(0xFFD32F2F),
          vibrationPattern: _chatVibration,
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
            'gastech_orders_sound_v3',
            'Orderan Masuk GasTech (Bunyi & Mengambang)',
            channelDescription: 'Notifikasi mengambang dengan bunyi chime & getar saat ada orderan baru masuk',
            importance: Importance.max,
            priority: Priority.max,
            icon: 'ic_stat_gastech',
            color: const Color(0xFFD32F2F),
            largeIcon: const DrawableResourceAndroidBitmap('ic_notif_logo'),
            playSound: true,
            sound: const RawResourceAndroidNotificationSound('gastech_notif'),
            enableVibration: true,
            vibrationPattern: _urgentVibration,
            visibility: NotificationVisibility.public,
            category: AndroidNotificationCategory.call,
            fullScreenIntent: true,
            ticker: 'Orderan baru masuk GasTech!',
            styleInformation: BigTextStyleInformation(body),
          ),
        ),
        payload: 'new_order',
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
            icon: 'ic_stat_gastech',
            color: Color(0xFFD32F2F),
            largeIcon: DrawableResourceAndroidBitmap('ic_notif_logo'),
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
        NotificationDetails(
          android: AndroidNotificationDetails(
            'gastech_chat_sound_v3',
            'Chat Admin GasTech (Bunyi & Mengambang)',
            channelDescription: 'Notifikasi mengambang dengan bunyi chime saat ada pesan chat baru dari Admin',
            importance: Importance.max,
            priority: Priority.max,
            icon: 'ic_stat_gastech',
            color: const Color(0xFFD32F2F),
            largeIcon: const DrawableResourceAndroidBitmap('ic_notif_logo'),
            playSound: true,
            sound: const RawResourceAndroidNotificationSound('gastech_notif'),
            enableVibration: true,
            vibrationPattern: _chatVibration,
            visibility: NotificationVisibility.public,
            category: AndroidNotificationCategory.message,
            ticker: 'Pesan baru dari Admin GasTech',
            styleInformation: BigTextStyleInformation(body),
          ),
        ),
        payload: 'admin_chat',
      );
    } catch (_) {}
  }
}
