import 'package:flutter/foundation.dart';

/// Timing knobs for [KioskController]; defaults follow the runtime contract.
@immutable
class KioskTimings {
  const KioskTimings({
    this.pollInterval = const Duration(seconds: 15),
    this.backoffInitial = const Duration(seconds: 1),
    this.backoffMax = const Duration(seconds: 10),
    this.idleTimeout = const Duration(seconds: 45),
    this.qrRetry = const Duration(seconds: 3),
    this.qrExpiryMargin = const Duration(seconds: 2),
    this.minQrRefresh = const Duration(seconds: 5),
    this.maxQrRefresh = const Duration(seconds: 300),
    this.maxPlausibleQrTtl = const Duration(hours: 1),
    this.highlight = const Duration(seconds: 3),
  });

  /// Fallback snapshot poll while SSE is down.
  final Duration pollInterval;

  /// SSE reconnect backoff: doubles from [backoffInitial] up to [backoffMax].
  final Duration backoffInitial;
  final Duration backoffMax;

  /// The server pings every 15 s; silence this long means a dead stream.
  final Duration idleTimeout;

  /// Retry delay after a failed QR fetch.
  final Duration qrRetry;

  /// Refresh this long before `expiresAt` when that comes before
  /// `refreshSeconds`.
  final Duration qrExpiryMargin;

  /// Bounds applied to the server's `refreshSeconds`.
  final Duration minQrRefresh;
  final Duration maxQrRefresh;

  /// An `expiresAt` further out than this (or already past) is treated as
  /// clock skew between kiosk and server.
  final Duration maxPlausibleQrTtl;

  /// How long a locker stays highlighted after a door event.
  final Duration highlight;
}
