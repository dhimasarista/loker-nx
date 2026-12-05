import 'dart:async';

import 'package:loker_kiosk/api/api_client.dart';
import 'package:loker_kiosk/api/api_errors.dart';
import 'package:loker_kiosk/api/models.dart';
import 'package:loker_kiosk/api/sse_client.dart';
import 'package:loker_kiosk/api/sse_parser.dart';

const ApiException networkDown = ApiException(
  ApiFailureKind.network,
  'connection refused',
);

/// Scriptable [KioskApi]. Each handler can be swapped mid-test.
class FakeApi implements KioskApi {
  FakeApi({required this.onSnapshot, required this.onQr});

  Future<Snapshot> Function() onSnapshot;
  Future<QrInfo> Function() onQr;

  /// Defaults to a live stream the test can push frames into via [stream].
  late Future<SseConnection> Function(String? lastEventId) onEvents = (
    _,
  ) async => openLive();

  int snapshotCalls = 0;
  int qrCalls = 0;
  final List<String?> eventsCalls = [];
  StreamController<SseFrame>? stream;
  int closedConnections = 0;

  SseConnection openLive() {
    final controller = StreamController<SseFrame>();
    stream = controller;
    return SseConnection(
      frames: controller.stream,
      close: () {
        closedConnections++;
        unawaited(controller.close());
      },
    );
  }

  @override
  Future<Snapshot> fetchSnapshot() {
    snapshotCalls++;
    return onSnapshot();
  }

  @override
  Future<QrInfo> fetchQr() {
    qrCalls++;
    return onQr();
  }

  @override
  Future<SseConnection> openEvents({String? lastEventId}) {
    eventsCalls.add(lastEventId);
    return onEvents(lastEventId);
  }
}
