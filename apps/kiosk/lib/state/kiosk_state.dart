import 'package:flutter/foundation.dart';

import '../api/models.dart';

/// Live-update channel status.
enum LinkStatus {
  /// First connection attempt in progress.
  connecting,

  /// SSE stream open; changes arrive pushed.
  live,

  /// SSE dropped; waiting to reconnect, polling as a fallback.
  reconnecting,
}

@immutable
class KioskState {
  const KioskState({
    this.snapshot,
    this.qr,
    this.link = LinkStatus.connecting,
    this.serverUnreachable = false,
    this.unauthorized = false,
    this.highlighted = const {},
  });

  /// Last known locker data. Kept while the server is unreachable.
  final Snapshot? snapshot;

  /// Current QR, or null while loading or after it expired.
  final QrInfo? qr;
  final LinkStatus link;
  final bool serverUnreachable;
  final bool unauthorized;

  /// Locker ids with a recent door event, shown briefly highlighted.
  final Set<String> highlighted;

  bool get deviceOffline => snapshot != null && !snapshot!.gateway.isHealthy;

  KioskState copyWith({
    Snapshot? snapshot,
    QrInfo? qr,
    bool clearQr = false,
    LinkStatus? link,
    bool? serverUnreachable,
    bool? unauthorized,
    Set<String>? highlighted,
  }) {
    return KioskState(
      snapshot: snapshot ?? this.snapshot,
      qr: clearQr ? null : (qr ?? this.qr),
      link: link ?? this.link,
      serverUnreachable: serverUnreachable ?? this.serverUnreachable,
      unauthorized: unauthorized ?? this.unauthorized,
      highlighted: highlighted ?? this.highlighted,
    );
  }
}
