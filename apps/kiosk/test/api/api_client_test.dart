import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:loker_kiosk/api/api_client.dart';
import 'package:loker_kiosk/api/api_errors.dart';
import 'package:loker_kiosk/api/sse_parser.dart';
import 'package:loker_kiosk/config.dart';

import '../fixtures.dart';

final KioskConfig config = KioskConfig(
  apiBase: Uri.parse('http://server:3000/loker/'),
  token: 't' * 32,
);

void main() {
  group('HttpKioskApi', () {
    test('sends the bearer token to the kiosk endpoint', () async {
      late http.Request seen;
      final api = HttpKioskApi(
        config: config,
        client: MockClient((request) async {
          seen = request;
          return http.Response(jsonEncode(snapshotJson()), 200);
        }),
      );

      final snapshot = await api.fetchSnapshot();

      expect(seen.url.toString(), 'http://server:3000/loker/api/kiosk/lockers');
      expect(seen.headers['Authorization'], 'Bearer ${'t' * 32}');
      expect(snapshot.lockers, hasLength(3));
    });

    test('maps 401 to UnauthorizedException', () async {
      final api = HttpKioskApi(
        config: config,
        client: MockClient((_) async => http.Response('', 401)),
      );

      expect(api.fetchQr(), throwsA(isA<UnauthorizedException>()));
    });

    test('maps other statuses and bad bodies to ApiException', () async {
      final http500 = HttpKioskApi(
        config: config,
        client: MockClient(
          (_) async => http.Response(
            '{"error":{"code":"internal","message":"boom"}}',
            500,
          ),
        ),
      );
      final badBody = HttpKioskApi(
        config: config,
        client: MockClient((_) async => http.Response('{"lockers":1}', 200)),
      );

      await expectLater(
        http500.fetchSnapshot(),
        throwsA(
          isA<ApiException>()
              .having((e) => e.kind, 'kind', ApiFailureKind.http)
              .having((e) => e.message, 'message', contains('boom')),
        ),
      );
      await expectLater(
        badBody.fetchSnapshot(),
        throwsA(
          isA<ApiException>().having(
            (e) => e.kind,
            'kind',
            ApiFailureKind.badResponse,
          ),
        ),
      );
    });

    test('maps connection failures to a network ApiException', () async {
      final api = HttpKioskApi(
        config: config,
        client: MockClient((_) async => throw http.ClientException('refused')),
      );

      expect(
        api.fetchSnapshot(),
        throwsA(isA<ApiException>().having((e) => e.isNetwork, 'net', true)),
      );
    });
  });

  group('openEvents', () {
    test('streams parsed frames and sends Last-Event-ID', () async {
      late http.BaseRequest seen;
      final api = HttpKioskApi(
        config: config,
        streamClientFactory: () => MockClient.streaming((request, _) async {
          seen = request;
          final body = Stream.fromIterable([
            utf8.encode(': ping\n\nevent: door\nid: 9\n'),
            utf8.encode('data: {}\n\n'),
          ]);
          return http.StreamedResponse(body, 200);
        }),
      );

      final connection = await api.openEvents(lastEventId: '8');
      final frames = await connection.frames.toList();

      expect(seen.url.path, '/loker/api/kiosk/events');
      expect(seen.headers['Last-Event-ID'], '8');
      expect(seen.headers['Accept'], 'text/event-stream');
      expect(frames.first, isA<SseComment>());
      final event = frames.last as SseEvent;
      expect(event.event, 'door');
      expect(event.id, '9');
    });

    test('throws UnauthorizedException on 401', () async {
      final api = HttpKioskApi(
        config: config,
        streamClientFactory: () => MockClient.streaming(
          (_, _) async => http.StreamedResponse(const Stream.empty(), 401),
        ),
      );

      expect(api.openEvents(), throwsA(isA<UnauthorizedException>()));
    });
  });
}
