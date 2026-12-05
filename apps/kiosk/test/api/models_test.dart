import 'package:flutter_test/flutter_test.dart';
import 'package:loker_kiosk/api/models.dart';

import '../fixtures.dart';

void main() {
  group('Snapshot.fromJson', () {
    test('parses the contract example', () {
      final s = Snapshot.fromJson(snapshotJson());

      expect(s.lockers, hasLength(3));
      expect(s.lockers.first.id, 'A01');
      expect(s.lockers.first.label, 'Loker A01');
      expect(s.lockers.first.status, LockerStatus.available);
      expect(s.lockers[1].status, LockerStatus.assigned);
      expect(s.lockers[2].door, DoorState.unknown);
      expect(s.gateway.isHealthy, isTrue);
      expect(s.wifiName, 'LOKER-WIFI');
      expect(s.generatedAt, t0);
      expect(s.availableCount, 1);
    });

    test('locker list is unmodifiable', () {
      final s = Snapshot.fromJson(snapshotJson());

      expect(() => s.lockers.add(s.lockers.first), throwsUnsupportedError);
    });

    test('reports an unhealthy gateway when the PLC is offline', () {
      final s = Snapshot.fromJson(snapshotJson(plcOnline: false));

      expect(s.gateway.isHealthy, isFalse);
    });

    final badInputs = <String, Object?>{
      'not an object': [1, 2],
      'missing lockers': {...snapshotJson()}..remove('lockers'),
      'lockers not a list': {...snapshotJson(), 'lockers': 'A01'},
      'unknown status': snapshotJson(
        lockers: [lockerJson('A01', status: 'broken')],
      ),
      'unknown door': snapshotJson(lockers: [lockerJson('A01', door: 'ajar')]),
      'empty id': snapshotJson(lockers: [lockerJson('')]),
      'gateway missing': {...snapshotJson()}..remove('gateway'),
      'gateway flag not bool': {
        ...snapshotJson(),
        'gateway': {'online': 'yes', 'plcOnline': true},
      },
      'bad timestamp': {...snapshotJson(), 'generatedAt': 'yesterday'},
    };
    badInputs.forEach((name, input) {
      test('rejects $name', () {
        expect(() => Snapshot.fromJson(input), throwsFormatException);
      });
    });
  });

  group('QrInfo.fromJson', () {
    Map<String, dynamic> json() => {
      'url': 'http://192.168.1.10:3000/scan?t=abc',
      'expiresAt': '2026-12-05T10:00:45.000Z',
      'refreshSeconds': 20,
    };

    test('parses a valid response', () {
      final q = QrInfo.fromJson(json());

      expect(q.url, endsWith('/scan?t=abc'));
      expect(q.expiresAt, DateTime.utc(2026, 12, 5, 10, 0, 45));
      expect(q.refreshSeconds, 20);
    });

    test('rejects a non-http url', () {
      expect(
        () => QrInfo.fromJson({...json(), 'url': 'javascript:alert(1)'}),
        throwsFormatException,
      );
    });

    test('rejects non-positive or non-integer refreshSeconds', () {
      expect(
        () => QrInfo.fromJson({...json(), 'refreshSeconds': 0}),
        throwsFormatException,
      );
      expect(
        () => QrInfo.fromJson({...json(), 'refreshSeconds': '20'}),
        throwsFormatException,
      );
    });
  });

  group('DoorEvent.fromJson', () {
    test('parses a StoredEvent row', () {
      final e = DoorEvent.fromJson({
        'id': 42,
        'lockerId': 'A01',
        'kind': 'door_open',
        'payload': null,
        'createdAt': '2026-12-05T10:00:00.000Z',
      });

      expect(e.id, 42);
      expect(e.lockerId, 'A01');
      expect(e.kind, 'door_open');
    });

    test('allows a device-wide event without lockerId', () {
      final e = DoorEvent.fromJson({
        'id': 1,
        'lockerId': null,
        'kind': 'plc_offline',
        'payload': null,
        'createdAt': '2026-12-05T10:00:00.000Z',
      });

      expect(e.lockerId, isNull);
    });

    test('rejects a missing or invalid id', () {
      expect(
        () => DoorEvent.fromJson({
          'id': 0,
          'lockerId': 'A01',
          'kind': 'door_open',
          'createdAt': '2026-12-05T10:00:00.000Z',
        }),
        throwsFormatException,
      );
      expect(
        () => DoorEvent.fromJson({'lockerId': 'A01'}),
        throwsFormatException,
      );
    });
  });
}
