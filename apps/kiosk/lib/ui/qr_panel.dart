import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../api/models.dart';
import 'clock_text.dart';
import 'labels.dart';
import 'palette.dart';

/// Right-hand panel: QR, caption, Wi-Fi name and clock.
class QrPanel extends StatelessWidget {
  const QrPanel({super.key, required this.qr, required this.wifiName});

  final QrInfo? qr;
  final String? wifiName;

  @override
  Widget build(BuildContext context) {
    final wifi = wifiName;
    return Container(
      decoration: BoxDecoration(
        color: Palette.surface,
        borderRadius: BorderRadius.circular(18),
      ),
      padding: const EdgeInsets.all(20),
      child: Column(
        children: [
          Expanded(child: LayoutBuilder(builder: _buildCode)),
          const SizedBox(height: 16),
          const Text(
            Labels.scanCaption,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: Palette.text,
              fontSize: 30,
              fontWeight: FontWeight.w700,
            ),
          ),
          if (wifi != null && wifi.isNotEmpty) ...[
            const SizedBox(height: 10),
            Text(
              Labels.wifi(wifi),
              textAlign: TextAlign.center,
              style: const TextStyle(color: Palette.textMuted, fontSize: 24),
            ),
          ],
          const SizedBox(height: 16),
          const ClockText(),
        ],
      ),
    );
  }

  Widget _buildCode(BuildContext context, BoxConstraints constraints) {
    final side = constraints.biggest.shortestSide;
    final current = qr;
    return Center(
      child: Container(
        width: side,
        height: side,
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(12),
        ),
        padding: EdgeInsets.all(side * 0.05),
        child: current == null
            ? const Center(
                child: Text(
                  Labels.loadingQr,
                  style: TextStyle(color: Colors.black54, fontSize: 24),
                ),
              )
            : QrImageView(
                data: current.url,
                padding: EdgeInsets.zero,
                errorCorrectionLevel: QrErrorCorrectLevel.M,
                semanticsLabel: Labels.scanCaption,
              ),
      ),
    );
  }
}
