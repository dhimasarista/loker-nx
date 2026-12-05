import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'api_errors.dart';
import 'sse_parser.dart';

/// An open event stream. Call [close] to drop the connection.
class SseConnection {
  const SseConnection({required this.frames, required this._close});

  final Stream<SseFrame> frames;
  final void Function() _close;

  void close() => _close();
}

/// Opens `GET url` as an event stream over [client]. The [client] is owned by
/// the connection and closed by [SseConnection.close] or on failure, which is
/// what reliably tears down the socket.
///
/// Throws [UnauthorizedException] on 401 and [ApiException] otherwise.
Future<SseConnection> openSse({
  required http.Client client,
  required Uri url,
  Map<String, String> headers = const {},
  String? lastEventId,
  Duration connectTimeout = const Duration(seconds: 10),
}) async {
  final request = http.Request('GET', url)
    ..headers.addAll({
      ...headers,
      'Accept': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Last-Event-ID': ?lastEventId,
    });

  final http.StreamedResponse response;
  try {
    response = await client.send(request).timeout(connectTimeout);
  } on TimeoutException {
    client.close();
    throw const ApiException(ApiFailureKind.network, 'SSE connect timeout');
  } on http.ClientException catch (e) {
    client.close();
    throw ApiException(ApiFailureKind.network, e.message);
  }

  if (response.statusCode != 200) {
    client.close();
    if (response.statusCode == 401) throw const UnauthorizedException();
    throw ApiException(
      ApiFailureKind.http,
      'SSE answered HTTP ${response.statusCode}',
    );
  }

  final parser = SseParser();
  final frames = response.stream
      .transform(utf8.decoder)
      .expand<SseFrame>(parser.add);
  return SseConnection(frames: frames, close: client.close);
}
