import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import '../config.dart';
import 'api_errors.dart';
import 'models.dart';
import 'sse_client.dart';

/// What the kiosk needs from `apps/web`. Read-only by design.
abstract interface class KioskApi {
  Future<Snapshot> fetchSnapshot();
  Future<QrInfo> fetchQr();
  Future<SseConnection> openEvents({String? lastEventId});
}

class HttpKioskApi implements KioskApi {
  HttpKioskApi({
    required this._config,
    http.Client? client,
    http.Client Function()? streamClientFactory,
    this.requestTimeout = const Duration(seconds: 8),
  }) : _client = client ?? http.Client(),
       _streamClientFactory = streamClientFactory ?? http.Client.new;

  final KioskConfig _config;
  final http.Client _client;
  final http.Client Function() _streamClientFactory;
  final Duration requestTimeout;

  Map<String, String> get _authHeaders => {
    'Authorization': 'Bearer ${_config.token}',
  };

  Uri _endpoint(String path) {
    final base = _config.apiBase;
    final prefix = base.path.endsWith('/')
        ? base.path.substring(0, base.path.length - 1)
        : base.path;
    return base.replace(path: '$prefix$path', query: null, fragment: null);
  }

  @override
  Future<Snapshot> fetchSnapshot() =>
      _getJson('/api/kiosk/lockers', Snapshot.fromJson);

  @override
  Future<QrInfo> fetchQr() => _getJson('/api/kiosk/qr', QrInfo.fromJson);

  @override
  Future<SseConnection> openEvents({String? lastEventId}) => openSse(
    client: _streamClientFactory(),
    url: _endpoint('/api/kiosk/events'),
    headers: _authHeaders,
    lastEventId: lastEventId,
  );

  void close() => _client.close();

  Future<T> _getJson<T>(String path, T Function(Object?) parse) async {
    final http.Response response;
    try {
      response = await _client
          .get(
            _endpoint(path),
            headers: {..._authHeaders, 'Accept': 'application/json'},
          )
          .timeout(requestTimeout);
    } on TimeoutException {
      throw ApiException(ApiFailureKind.network, 'timeout on $path');
    } on http.ClientException catch (e) {
      throw ApiException(ApiFailureKind.network, e.message);
    }

    if (response.statusCode == 401) throw const UnauthorizedException();
    if (response.statusCode != 200) {
      throw ApiException(
        ApiFailureKind.http,
        'HTTP ${response.statusCode} on $path: ${_errorMessage(response)}',
      );
    }
    try {
      return parse(jsonDecode(utf8.decode(response.bodyBytes)));
    } on FormatException catch (e) {
      throw ApiException(ApiFailureKind.badResponse, '$path: ${e.message}');
    }
  }

  /// Pulls `error.message` from the contract error body when present.
  static String _errorMessage(http.Response response) {
    try {
      final body = jsonDecode(response.body);
      if (body is Map && body['error'] is Map) {
        final message = (body['error'] as Map)['message'];
        if (message is String) return message;
      }
    } on FormatException {
      // Not JSON; fall through to the status-only message.
    }
    return 'no error body';
  }
}
