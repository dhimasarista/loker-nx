import 'dart:convert';

import 'package:fake_async/fake_async.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:loker_kiosk/api/api_errors.dart';
import 'package:loker_kiosk/api/sse_parser.dart';
import 'package:loker_kiosk/state/kiosk_controller.dart';
import 'package:loker_kiosk/state/kiosk_state.dart';

import '../fixtures.dart';
import 'fake_api.dart';

typedef Body = void Function(FakeAsync fa, FakeApi api, KioskController c);

/// Runs [body] in fake time with a started controller. [setup] adjusts the
/// fake API before start.
void run(
  Body body, {
  void Function(FakeApi api, DateTime Function() now)? setup,
}) {
  fakeAsync((fa) {
    final clock = fa.getClock(t0);
    DateTime now() => clock.now();
    final api = FakeApi(
      onSnapshot: () async => snapshot(generatedAt: now()),
      onQr: () async => qr(expiresAt: now().add(const Duration(seconds: 45))),
    );
    setup?.call(api, now);
    final controller = KioskController(api: api, now: now)..start();
    fa.flushMicrotasks();
    body(fa, api, controller);
    controller.dispose();
    fa.flushMicrotasks();
  });
}

SseEvent snapshotEvent(Map<String, dynamic> json) =>
    SseEvent(event: 'snapshot', data: jsonEncode(json));

void main() {
  test('loads the snapshot on start and replaces it on SSE snapshot', () {
    run((fa, api, c) {
      expect(c.value.snapshot!.lockers, hasLength(3));
      expect(c.value.link, LinkStatus.live);

      api.stream!.add(
        snapshotEvent(
          snapshotJson(
            lockers: [lockerJson('B01')],
            plcOnline: false,
            generatedAt: t0.add(const Duration(seconds: 1)),
          ),
        ),
      );
      fa.flushMicrotasks();

      expect(c.value.snapshot!.lockers.single.id, 'B01');
      expect(c.value.deviceOffline, isTrue);
    });
  });

  test('ignores a malformed snapshot event and keeps the last data', () {
    run((fa, api, c) {
      api.stream!.add(const SseEvent(event: 'snapshot', data: '{"bad":1}'));
      fa.flushMicrotasks();

      expect(c.value.snapshot!.lockers, hasLength(3));
      expect(c.value.link, LinkStatus.live);
    });
  });

  group('QR', () {
    test('refreshes every refreshSeconds', () {
      run((fa, api, c) {
        expect(api.qrCalls, 1);
        expect(c.value.qr, isNotNull);

        fa.elapse(const Duration(seconds: 19));
        expect(api.qrCalls, 1);
        fa.elapse(const Duration(seconds: 1));
        expect(api.qrCalls, 2);
        fa.elapse(const Duration(seconds: 20));
        expect(api.qrCalls, 3);
      });
    });

    test('refreshes before expiresAt when that comes first', () {
      run(
        setup: (api, now) =>
            api.onQr = () async =>
                qr(expiresAt: now().add(const Duration(seconds: 10))),
        (fa, api, c) {
          fa.elapse(const Duration(seconds: 7));
          expect(api.qrCalls, 1);
          fa.elapse(const Duration(seconds: 1));
          expect(api.qrCalls, 2);
        },
      );
    });

    test('hides the QR once it expires while refresh keeps failing', () {
      run((fa, api, c) {
        api.onQr = () async => throw networkDown;

        fa.elapse(const Duration(seconds: 44));
        expect(c.value.qr, isNotNull);
        expect(api.qrCalls, greaterThan(2), reason: 'retries after failure');

        fa.elapse(const Duration(seconds: 1));
        expect(c.value.qr, isNull);
      });
    });

    test('falls back to refreshSeconds when the kiosk clock is skewed', () {
      run(
        setup: (api, now) =>
            api.onQr = () async =>
                qr(expiresAt: now().subtract(const Duration(hours: 2))),
        (fa, api, c) {
          expect(c.value.qr, isNotNull);
          fa.elapse(const Duration(seconds: 19));
          expect(api.qrCalls, 1);
          fa.elapse(const Duration(seconds: 1));
          expect(api.qrCalls, 2);
          expect(c.value.qr, isNotNull);
        },
      );
    });
  });

  group('SSE reconnect', () {
    test('backs off 1, 2, 4, 8, 10, 10 seconds', () {
      final attempts = <int>[];
      run(
        setup: (api, now) => api.onEvents = (_) async {
          attempts.add(now().difference(t0).inSeconds);
          throw networkDown;
        },
        (fa, api, c) {
          fa.elapse(const Duration(seconds: 40));
          expect(attempts, [0, 1, 3, 7, 15, 25, 35]);
          expect(c.value.link, LinkStatus.connecting);
        },
      );
    });

    test('reconnects with Last-Event-ID after the stream closes', () {
      run((fa, api, c) {
        api.stream!
          ..add(
            SseEvent(
              event: 'door',
              id: '42',
              data: jsonEncode({
                'id': 42,
                'lockerId': 'A01',
                'kind': 'door_open',
                'payload': null,
                'createdAt': t0.toIso8601String(),
              }),
            ),
          )
          ..close();
        fa.flushMicrotasks();

        expect(c.value.highlighted, contains('A01'));
        expect(c.value.link, LinkStatus.reconnecting);
        expect(api.snapshotCalls, 2, reason: 'immediate fallback fetch');

        fa.elapse(const Duration(seconds: 1));
        expect(api.eventsCalls, [null, '42']);
        expect(c.value.link, LinkStatus.live);

        fa.elapse(const Duration(seconds: 3));
        expect(c.value.highlighted, isEmpty);
      });
    });

    test('drops a silent stream after the idle timeout', () {
      run((fa, api, c) {
        fa.elapse(const Duration(seconds: 30));
        api.stream!.add(const SseComment('ping'));
        fa.elapse(const Duration(seconds: 30));
        expect(api.eventsCalls, hasLength(1));

        fa.elapse(const Duration(seconds: 15));
        expect(api.closedConnections, 1);
        fa.elapse(const Duration(seconds: 1));
        expect(api.eventsCalls, hasLength(2));
      });
    });
  });

  group('fallback and errors', () {
    test('polls the snapshot every 15 s only while SSE is down', () {
      run(setup: (api, _) => api.onEvents = (_) async => throw networkDown, (
        fa,
        api,
        c,
      ) {
        expect(api.snapshotCalls, 1);
        fa.elapse(const Duration(seconds: 15));
        expect(api.snapshotCalls, 2);
        fa.elapse(const Duration(seconds: 15));
        expect(api.snapshotCalls, 3);
      });
    });

    test('does not poll while SSE is live', () {
      run((fa, api, c) {
        fa.elapse(const Duration(seconds: 30));
        api.stream!.add(const SseComment('ping'));
        fa.elapse(const Duration(seconds: 10));
        expect(api.snapshotCalls, 1);
      });
    });

    test('keeps the last data and flags the server as unreachable', () {
      run(setup: (api, _) => api.onEvents = (_) async => throw networkDown, (
        fa,
        api,
        c,
      ) {
        api.onSnapshot = () async => throw networkDown;
        fa.elapse(const Duration(seconds: 15));

        expect(c.value.serverUnreachable, isTrue);
        expect(c.value.snapshot!.lockers, hasLength(3));
      });
    });

    test('401 shows unauthorized until a request succeeds again', () {
      run(
        setup: (api, _) {
          api.onSnapshot = () async => throw const UnauthorizedException();
          api.onQr = () async => throw const UnauthorizedException();
          api.onEvents = (_) async => throw const UnauthorizedException();
        },
        (fa, api, c) {
          expect(c.value.unauthorized, isTrue);
          expect(c.value.snapshot, isNull);

          api.onEvents = (_) async => api.openLive();
          fa.elapse(const Duration(seconds: 1));

          expect(c.value.unauthorized, isFalse);
          expect(c.value.link, LinkStatus.live);
        },
      );
    });
  });
}
