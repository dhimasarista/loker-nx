import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:loker_kiosk/config.dart';
import 'package:loker_kiosk/state/kiosk_state.dart';
import 'package:loker_kiosk/ui/kiosk_app.dart';
import 'package:loker_kiosk/ui/kiosk_screen.dart';
import 'package:loker_kiosk/ui/labels.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../fixtures.dart';
import '../state/fake_api.dart';

Future<void> pumpScreen(
  WidgetTester tester,
  KioskState state, {
  Size size = const Size(1280, 720),
}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(body: KioskScreen(state: ValueNotifier(state))),
    ),
  );
}

KioskState liveState({bool plcOnline = true, bool withQr = true}) => KioskState(
  snapshot: snapshot(
    plcOnline: plcOnline,
    lockers: [
      lockerJson('A01'),
      lockerJson('A02'),
      lockerJson('A03', status: 'assigned', door: 'open'),
      lockerJson('A04', status: 'disabled', door: 'unknown'),
      lockerJson('A05'),
    ],
  ),
  qr: withQr ? qr(expiresAt: t0.add(const Duration(seconds: 45))) : null,
  link: LinkStatus.live,
);

void main() {
  testWidgets('shows the available count, statuses and doors', (tester) async {
    await pumpScreen(tester, liveState());

    expect(find.text('3 loker tersedia'), findsOneWidget);
    expect(find.text('Loker A01'), findsOneWidget);
    expect(find.text('Tersedia'), findsNWidgets(3));
    expect(find.text('Dipakai'), findsOneWidget);
    expect(find.text('Nonaktif'), findsOneWidget);
    expect(find.text('Pintu: Terbuka'), findsOneWidget);
    expect(find.text('Pintu: Belum terbaca'), findsOneWidget);
    expect(find.text(Labels.linkLive), findsOneWidget);
  });

  testWidgets('renders the QR code, caption and Wi-Fi name', (tester) async {
    await pumpScreen(tester, liveState());

    expect(find.byType(QrImageView), findsOneWidget);
    expect(find.text(Labels.scanCaption), findsOneWidget);
    expect(find.text('Sambungkan ke Wi-Fi: LOKER-WIFI'), findsOneWidget);
  });

  testWidgets('shows a placeholder while the QR is missing', (tester) async {
    await pumpScreen(tester, liveState(withQr: false));

    expect(find.byType(QrImageView), findsNothing);
    expect(find.text(Labels.loadingQr), findsOneWidget);
  });

  testWidgets('shows the offline banner only when the PLC is offline', (
    tester,
  ) async {
    await pumpScreen(tester, liveState());
    expect(find.text(Labels.deviceOffline), findsNothing);

    await pumpScreen(tester, liveState(plcOnline: false));
    expect(find.text(Labels.deviceOffline), findsOneWidget);
  });

  testWidgets('keeps data and shows the unreachable status', (tester) async {
    final state = liveState().copyWith(
      link: LinkStatus.reconnecting,
      serverUnreachable: true,
    );

    await pumpScreen(tester, state);

    expect(find.text(Labels.serverUnreachable), findsOneWidget);
    expect(find.text('3 loker tersedia'), findsOneWidget);
  });

  testWidgets('shows the wrong-token screen on 401', (tester) async {
    await pumpScreen(tester, const KioskState(unauthorized: true));

    expect(find.text(Labels.unauthorized), findsOneWidget);
    expect(find.byType(QrImageView), findsNothing);
  });

  testWidgets('lays out without overflow at 1280x720 and 1920x1080', (
    tester,
  ) async {
    final many = KioskState(
      snapshot: snapshot(
        lockers: [for (var i = 1; i <= 24; i++) lockerJson('B$i')],
        online: false,
      ),
      qr: qr(expiresAt: t0),
      link: LinkStatus.reconnecting,
      serverUnreachable: true,
    );

    for (final size in const [Size(1280, 720), Size(1920, 1080)]) {
      await pumpScreen(tester, many, size: size);
      expect(tester.takeException(), isNull, reason: '$size');
      expect(find.text('24 loker tersedia'), findsOneWidget);
    }
  });

  testWidgets('KioskApp shows the config error screen', (tester) async {
    await tester.pumpWidget(
      const KioskApp(config: ConfigError('KIOSK_TOKEN belum diatur.')),
    );

    expect(find.text(Labels.configErrorTitle), findsOneWidget);
    expect(find.text('KIOSK_TOKEN belum diatur.'), findsOneWidget);
  });

  testWidgets('KioskApp wires a valid config to the live screen', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 720);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final api = FakeApi(
      onSnapshot: () async => snapshot(),
      onQr: () async =>
          qr(expiresAt: DateTime.now().add(const Duration(seconds: 45))),
    );

    await tester.pumpWidget(
      KioskApp(
        config: ConfigOk(
          KioskConfig(apiBase: Uri.parse(defaultApiBase), token: 'x' * 32),
        ),
        apiFactory: (_) => api,
      ),
    );
    await tester.pump();

    expect(find.text('1 loker tersedia'), findsOneWidget);
    expect(find.byType(QrImageView), findsOneWidget);
    expect(find.text(Labels.linkLive), findsOneWidget);

    await tester.pumpWidget(const SizedBox());
  });
}
