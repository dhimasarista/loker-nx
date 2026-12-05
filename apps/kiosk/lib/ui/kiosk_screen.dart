import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../state/kiosk_state.dart';
import 'labels.dart';
import 'locker_grid.dart';
import 'message_screen.dart';
import 'palette.dart';
import 'qr_panel.dart';
import 'status_bar.dart';

/// The kiosk display, driven by any [ValueListenable] of [KioskState].
class KioskScreen extends StatelessWidget {
  const KioskScreen({super.key, required this.state});

  final ValueListenable<KioskState> state;

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<KioskState>(
      valueListenable: state,
      builder: (context, value, _) {
        if (value.unauthorized) {
          return const MessageScreen(title: Labels.unauthorized);
        }
        return _KioskLayout(state: value);
      },
    );
  }
}

class _KioskLayout extends StatelessWidget {
  const _KioskLayout({required this.state});

  final KioskState state;

  @override
  Widget build(BuildContext context) {
    final snapshot = state.snapshot;
    return ColoredBox(
      color: Palette.background,
      child: Column(
        children: [
          if (state.deviceOffline) const OfflineBanner(),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Expanded(
                    flex: 13,
                    child: snapshot == null
                        ? _Placeholder(state: state)
                        : LockerGrid(
                            lockers: snapshot.lockers,
                            highlighted: state.highlighted,
                          ),
                  ),
                  const SizedBox(width: 24),
                  Expanded(
                    flex: 7,
                    child: QrPanel(qr: state.qr, wifiName: snapshot?.wifiName),
                  ),
                ],
              ),
            ),
          ),
          StatusBar(state: state),
        ],
      ),
    );
  }
}

class _Placeholder extends StatelessWidget {
  const _Placeholder({required this.state});

  final KioskState state;

  @override
  Widget build(BuildContext context) {
    final text = state.serverUnreachable
        ? Labels.serverUnreachable
        : Labels.loadingLockers;
    return Center(
      child: Text(
        text,
        textAlign: TextAlign.center,
        style: const TextStyle(color: Palette.textMuted, fontSize: 36),
      ),
    );
  }
}
