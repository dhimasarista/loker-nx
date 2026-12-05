import 'package:flutter/foundation.dart';

/// Debug-only log line. Release builds stay silent (no console on a kiosk).
void logDebug(String message) {
  if (kDebugMode) debugPrint('[kiosk] $message');
}
