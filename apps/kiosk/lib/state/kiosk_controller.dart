import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';

import '../api/api_client.dart';
import '../api/api_errors.dart';
import '../api/models.dart';
import '../api/sse_client.dart';
import '../api/sse_parser.dart';
import '../log.dart';
import 'kiosk_state.dart';
import 'kiosk_timings.dart';

/// Owns all server traffic for the kiosk screen: the initial and fallback
/// snapshot fetches, the QR refresh loop and the SSE live stream with
/// reconnect. Read-only: it never sends anything that changes data.
class KioskController extends ValueNotifier<KioskState> {
  KioskController({
    required this._api,
    DateTime Function()? now,
    this.timings = const KioskTimings(),
  }) : _now = now ?? DateTime.now,
       super(const KioskState());

  final KioskApi _api;
  final DateTime Function() _now;
  final KioskTimings timings;

  bool _started = false;
  bool _disposed = false;

  Timer? _pollTimer;
  Timer? _qrTimer;
  Timer? _qrExpiryTimer;
  bool _qrInFlight = false;

  SseConnection? _connection;
  StreamSubscription<SseFrame>? _subscription;
  Timer? _reconnectTimer;
  Timer? _idleTimer;
  late Duration _backoff = timings.backoffInitial;
  bool _wasLive = false;
  String? _lastEventId;
  final Map<String, Timer> _highlightTimers = {};

  void start() {
    if (_started || _disposed) return;
    _started = true;
    unawaited(_refreshSnapshot());
    unawaited(_refreshQr());
    unawaited(_connect());
    _pollTimer = Timer.periodic(timings.pollInterval, (_) {
      if (value.link != LinkStatus.live) unawaited(_refreshSnapshot());
    });
  }

  // ---- snapshot -----------------------------------------------------------

  Future<void> _refreshSnapshot() async {
    try {
      final snapshot = await _api.fetchSnapshot();
      if (_disposed) return;
      final current = value.snapshot;
      final isStale =
          current != null && snapshot.generatedAt.isBefore(current.generatedAt);
      _update(
        value.copyWith(
          snapshot: isStale ? null : snapshot,
          serverUnreachable: false,
          unauthorized: false,
        ),
      );
    } catch (error) {
      _onRequestError('snapshot', error);
    }
  }

  // ---- QR -----------------------------------------------------------------

  Future<void> _refreshQr() async {
    if (_qrInFlight || _disposed) return;
    _qrInFlight = true;
    _qrTimer?.cancel();
    try {
      final qr = await _api.fetchQr();
      if (_disposed) return;
      _applyQr(qr);
    } catch (error) {
      _onRequestError('qr', error);
      _qrTimer = Timer(timings.qrRetry, _refreshQr);
    } finally {
      _qrInFlight = false;
    }
  }

  void _applyQr(QrInfo qr) {
    var remaining = qr.expiresAt.difference(_now());
    if (remaining <= Duration.zero || remaining > timings.maxPlausibleQrTtl) {
      // Kiosk clock disagrees with the server; trust refreshSeconds instead.
      logDebug('QR expiresAt ${qr.expiresAt} implausible, assuming clock skew');
      remaining = Duration(seconds: qr.refreshSeconds * 2);
    }
    final refresh = Duration(
      seconds: qr.refreshSeconds.clamp(
        timings.minQrRefresh.inSeconds,
        timings.maxQrRefresh.inSeconds,
      ),
    );
    final beforeExpiry = remaining - timings.qrExpiryMargin;
    final next = _maxDuration(
      refresh < beforeExpiry ? refresh : beforeExpiry,
      const Duration(seconds: 1),
    );
    _qrTimer = Timer(next, _refreshQr);
    _qrExpiryTimer?.cancel();
    _qrExpiryTimer = Timer(remaining, () {
      logDebug('QR expired before a refresh succeeded');
      _update(value.copyWith(clearQr: true));
    });
    _update(
      value.copyWith(qr: qr, serverUnreachable: false, unauthorized: false),
    );
  }

  // ---- SSE ----------------------------------------------------------------

  Future<void> _connect() async {
    if (_disposed) return;
    _update(
      value.copyWith(
        link: _wasLive ? LinkStatus.reconnecting : LinkStatus.connecting,
      ),
    );
    try {
      final connection = await _api.openEvents(lastEventId: _lastEventId);
      if (_disposed) {
        connection.close();
        return;
      }
      _connection = connection;
      _wasLive = true;
      _update(
        value.copyWith(
          link: LinkStatus.live,
          serverUnreachable: false,
          unauthorized: false,
        ),
      );
      _armIdleTimer();
      _subscription = connection.frames.listen(
        _onFrame,
        onError: (Object error) => _dropConnection('stream error: $error'),
        onDone: () => _dropConnection('stream closed'),
        cancelOnError: true,
      );
    } catch (error) {
      _onRequestError('events', error);
      _scheduleReconnect();
    }
  }

  void _onFrame(SseFrame frame) {
    _armIdleTimer();
    if (frame is! SseEvent) return;
    _lastEventId = frame.id ?? _lastEventId;
    try {
      switch (frame.event) {
        case 'snapshot':
          final snapshot = Snapshot.fromJson(jsonDecode(frame.data));
          _backoff = timings.backoffInitial;
          _update(value.copyWith(snapshot: snapshot, serverUnreachable: false));
        case 'door':
          final lockerId = DoorEvent.fromJson(jsonDecode(frame.data)).lockerId;
          if (lockerId != null) _highlight(lockerId);
      }
    } on FormatException catch (e) {
      logDebug('ignored bad ${frame.event} event: ${e.message}');
    }
  }

  void _dropConnection(String reason) {
    if (_disposed) return;
    logDebug('SSE dropped ($reason)');
    _closeConnection();
    _update(value.copyWith(link: LinkStatus.reconnecting));
    unawaited(_refreshSnapshot());
    _scheduleReconnect();
  }

  void _scheduleReconnect() {
    if (_disposed) return;
    final delay = _backoff;
    _backoff = _minDuration(_backoff * 2, timings.backoffMax);
    _reconnectTimer?.cancel();
    _reconnectTimer = Timer(delay, () => unawaited(_connect()));
  }

  void _armIdleTimer() {
    _idleTimer?.cancel();
    _idleTimer = Timer(timings.idleTimeout, () {
      _dropConnection('no data for ${timings.idleTimeout.inSeconds}s');
    });
  }

  void _closeConnection() {
    _idleTimer?.cancel();
    unawaited(_subscription?.cancel());
    _subscription = null;
    _connection?.close();
    _connection = null;
  }

  void _highlight(String lockerId) {
    _highlightTimers.remove(lockerId)?.cancel();
    _highlightTimers[lockerId] = Timer(timings.highlight, () {
      _highlightTimers.remove(lockerId);
      _update(
        value.copyWith(
          highlighted: Set.unmodifiable(
            {...value.highlighted}..remove(lockerId),
          ),
        ),
      );
    });
    _update(
      value.copyWith(
        highlighted: Set.unmodifiable({...value.highlighted, lockerId}),
      ),
    );
  }

  // ---- shared -------------------------------------------------------------

  void _onRequestError(String what, Object error) {
    if (_disposed) return;
    logDebug('$what failed: $error');
    if (error is UnauthorizedException) {
      _update(value.copyWith(unauthorized: true));
    } else if (error is ApiException &&
        error.isNetwork &&
        value.link != LinkStatus.live) {
      _update(value.copyWith(serverUnreachable: true));
    }
  }

  void _update(KioskState next) {
    if (!_disposed) value = next;
  }

  @override
  void dispose() {
    _disposed = true;
    _pollTimer?.cancel();
    _qrTimer?.cancel();
    _qrExpiryTimer?.cancel();
    _reconnectTimer?.cancel();
    _closeConnection();
    for (final timer in _highlightTimers.values) {
      timer.cancel();
    }
    _highlightTimers.clear();
    super.dispose();
  }
}

Duration _minDuration(Duration a, Duration b) => a < b ? a : b;

Duration _maxDuration(Duration a, Duration b) =>
    Duration(microseconds: math.max(a.inMicroseconds, b.inMicroseconds));
