import 'package:flutter/material.dart';

import '../api/api_client.dart';
import '../config.dart';
import '../state/kiosk_controller.dart';
import 'kiosk_screen.dart';
import 'labels.dart';
import 'message_screen.dart';
import 'palette.dart';

typedef KioskApiFactory = KioskApi Function(KioskConfig config);

KioskApi _defaultApi(KioskConfig config) => HttpKioskApi(config: config);

class KioskApp extends StatelessWidget {
  const KioskApp({
    super.key,
    required this.config,
    this.apiFactory = _defaultApi,
  });

  final ConfigResult config;
  final KioskApiFactory apiFactory;

  @override
  Widget build(BuildContext context) {
    final current = config;
    return MaterialApp(
      title: 'Loker Kiosk',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        brightness: Brightness.dark,
        scaffoldBackgroundColor: Palette.background,
        colorScheme: ColorScheme.fromSeed(
          seedColor: Palette.available,
          brightness: Brightness.dark,
        ),
      ),
      home: Scaffold(
        body: switch (current) {
          ConfigError(:final message) => MessageScreen(
            title: Labels.configErrorTitle,
            detail: message,
          ),
          ConfigOk(:final config) => _LiveKiosk(api: apiFactory(config)),
        },
      ),
    );
  }
}

/// Owns the controller lifecycle for a valid config.
class _LiveKiosk extends StatefulWidget {
  const _LiveKiosk({required this.api});

  final KioskApi api;

  @override
  State<_LiveKiosk> createState() => _LiveKioskState();
}

class _LiveKioskState extends State<_LiveKiosk> {
  late final KioskController _controller = KioskController(api: widget.api);

  @override
  void initState() {
    super.initState();
    _controller.start();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => KioskScreen(state: _controller);
}
