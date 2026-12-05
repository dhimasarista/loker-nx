import 'package:flutter/material.dart';

import '../state/kiosk_state.dart';
import 'labels.dart';
import 'palette.dart';

/// Red full-width banner shown while the gateway or PLC is offline.
class OfflineBanner extends StatelessWidget {
  const OfflineBanner({super.key});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      color: Palette.danger,
      padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 24),
      child: const Text(
        Labels.deviceOffline,
        textAlign: TextAlign.center,
        style: TextStyle(
          color: Colors.white,
          fontSize: 34,
          fontWeight: FontWeight.w800,
        ),
      ),
    );
  }
}

/// Bottom bar: server link state and the time of the last data.
class StatusBar extends StatelessWidget {
  const StatusBar({super.key, required this.state});

  final KioskState state;

  @override
  Widget build(BuildContext context) {
    final (color, text) = _linkLabel(state);
    final generatedAt = state.snapshot?.generatedAt.toLocal();
    return Container(
      color: Palette.surface,
      padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 24),
      child: Row(
        children: [
          Icon(Icons.circle, color: color, size: 18),
          const SizedBox(width: 12),
          Expanded(
            child: Text(
              text,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Palette.text, fontSize: 22),
            ),
          ),
          if (generatedAt != null)
            Text(
              'Data: ${formatTimeSeconds(generatedAt)}',
              style: const TextStyle(color: Palette.textMuted, fontSize: 20),
            ),
        ],
      ),
    );
  }

  static (Color, String) _linkLabel(KioskState state) {
    if (state.serverUnreachable && state.link != LinkStatus.live) {
      return (Palette.danger, Labels.serverUnreachable);
    }
    return switch (state.link) {
      LinkStatus.live => (Palette.ok, Labels.linkLive),
      LinkStatus.connecting => (Palette.warn, Labels.linkConnecting),
      LinkStatus.reconnecting => (Palette.warn, Labels.linkReconnecting),
    };
  }
}
