import 'package:flutter/foundation.dart';

import 'json_read.dart';

enum LockerStatus { available, assigned, disabled }

enum DoorState { open, closed, unknown }

const Map<String, LockerStatus> _statusWire = {
  'available': LockerStatus.available,
  'assigned': LockerStatus.assigned,
  'disabled': LockerStatus.disabled,
};

const Map<String, DoorState> _doorWire = {
  'open': DoorState.open,
  'closed': DoorState.closed,
  'unknown': DoorState.unknown,
};

@immutable
class Locker {
  const Locker({
    required this.id,
    required this.label,
    required this.status,
    required this.door,
  });

  factory Locker.fromJson(Object? raw) {
    final json = asObject(raw, 'locker');
    return Locker(
      id: readString(json, 'id'),
      label: readString(json, 'label'),
      status: readEnum(json, 'status', _statusWire),
      door: readEnum(json, 'door', _doorWire),
    );
  }

  final String id;
  final String label;
  final LockerStatus status;
  final DoorState door;
}

@immutable
class GatewayStatus {
  const GatewayStatus({required this.online, required this.plcOnline});

  factory GatewayStatus.fromJson(Object? raw) {
    final json = asObject(raw, 'gateway');
    return GatewayStatus(
      online: readBool(json, 'online'),
      plcOnline: readBool(json, 'plcOnline'),
    );
  }

  final bool online;
  final bool plcOnline;

  bool get isHealthy => online && plcOnline;
}

/// `GET /api/kiosk/lockers` and SSE `event: snapshot`.
@immutable
class Snapshot {
  const Snapshot({
    required this.lockers,
    required this.gateway,
    required this.wifiName,
    required this.generatedAt,
  });

  factory Snapshot.fromJson(Object? raw) {
    final json = asObject(raw, 'snapshot');
    return Snapshot(
      lockers: List.unmodifiable(
        readList(json, 'lockers').map(Locker.fromJson),
      ),
      gateway: GatewayStatus.fromJson(json['gateway']),
      wifiName: readNullableString(json, 'wifiName') ?? '',
      generatedAt: readTimestamp(json, 'generatedAt'),
    );
  }

  final List<Locker> lockers;
  final GatewayStatus gateway;
  final String wifiName;
  final DateTime generatedAt;

  int get availableCount =>
      lockers.where((l) => l.status == LockerStatus.available).length;
}

/// `GET /api/kiosk/qr`.
@immutable
class QrInfo {
  const QrInfo({
    required this.url,
    required this.expiresAt,
    required this.refreshSeconds,
  });

  factory QrInfo.fromJson(Object? raw) {
    final json = asObject(raw, 'qr');
    final url = readString(json, 'url');
    final uri = Uri.tryParse(url);
    if (uri == null || !(uri.isScheme('http') || uri.isScheme('https'))) {
      throw FormatException('"url": not an http(s) URL: $url');
    }
    final refresh = readInt(json, 'refreshSeconds');
    if (refresh <= 0) {
      throw const FormatException('"refreshSeconds": must be positive');
    }
    return QrInfo(
      url: url,
      expiresAt: readTimestamp(json, 'expiresAt'),
      refreshSeconds: refresh,
    );
  }

  final String url;
  final DateTime expiresAt;
  final int refreshSeconds;
}

/// SSE `event: door`: one `StoredEvent` row from `@loker/core`.
@immutable
class DoorEvent {
  const DoorEvent({
    required this.id,
    required this.lockerId,
    required this.kind,
    required this.createdAt,
  });

  factory DoorEvent.fromJson(Object? raw) {
    final json = asObject(raw, 'door event');
    final id = readInt(json, 'id');
    if (id <= 0) throw const FormatException('"id": must be positive');
    return DoorEvent(
      id: id,
      lockerId: readNullableString(json, 'lockerId'),
      kind: readString(json, 'kind'),
      createdAt: readTimestamp(json, 'createdAt'),
    );
  }

  final int id;
  final String? lockerId;

  /// `door_open`, `door_closed`, `fault` or `plc_offline`; kept as a string
  /// because the kiosk only uses it for a highlight.
  final String kind;
  final DateTime createdAt;
}
