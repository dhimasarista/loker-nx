import 'package:loker_kiosk/api/models.dart';

final DateTime t0 = DateTime.utc(2026, 12, 5, 10);

Map<String, dynamic> lockerJson(
  String id, {
  String status = 'available',
  String door = 'closed',
}) => {'id': id, 'label': 'Loker $id', 'status': status, 'door': door};

Map<String, dynamic> snapshotJson({
  List<Map<String, dynamic>>? lockers,
  bool online = true,
  bool plcOnline = true,
  String wifiName = 'LOKER-WIFI',
  DateTime? generatedAt,
}) => {
  'lockers':
      lockers ??
      [
        lockerJson('A01'),
        lockerJson('A02', status: 'assigned'),
        lockerJson('A03', status: 'disabled', door: 'unknown'),
      ],
  'gateway': {'online': online, 'plcOnline': plcOnline},
  'wifiName': wifiName,
  'generatedAt': (generatedAt ?? t0).toIso8601String(),
};

Snapshot snapshot({
  List<Map<String, dynamic>>? lockers,
  bool online = true,
  bool plcOnline = true,
  DateTime? generatedAt,
}) => Snapshot.fromJson(
  snapshotJson(
    lockers: lockers,
    online: online,
    plcOnline: plcOnline,
    generatedAt: generatedAt,
  ),
);

QrInfo qr({
  String url = 'http://192.168.1.10:3000/scan?t=abc',
  required DateTime expiresAt,
  int refreshSeconds = 20,
}) => QrInfo(url: url, expiresAt: expiresAt, refreshSeconds: refreshSeconds);
