import 'package:flutter/material.dart';

import 'config.dart';
import 'ui/kiosk_app.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final config = await loadConfig();
  runApp(KioskApp(config: config));
}
