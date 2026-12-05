/// The server rejected the kiosk token (HTTP 401).
class UnauthorizedException implements Exception {
  const UnauthorizedException();

  @override
  String toString() => 'UnauthorizedException';
}

enum ApiFailureKind {
  /// Server unreachable: connection refused, DNS, timeout, dropped socket.
  network,

  /// Server answered with an unexpected HTTP status.
  http,

  /// Server answered 200 but the body did not match the contract.
  badResponse,
}

class ApiException implements Exception {
  const ApiException(this.kind, this.message);

  final ApiFailureKind kind;
  final String message;

  bool get isNetwork => kind == ApiFailureKind.network;

  @override
  String toString() => 'ApiException(${kind.name}): $message';
}
