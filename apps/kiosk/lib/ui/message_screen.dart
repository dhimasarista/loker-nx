import 'package:flutter/material.dart';

import 'palette.dart';

/// Full-screen blocking message (config error, wrong token).
class MessageScreen extends StatelessWidget {
  const MessageScreen({super.key, required this.title, this.detail});

  final String title;
  final String? detail;

  @override
  Widget build(BuildContext context) {
    final text = detail;
    return ColoredBox(
      color: Palette.background,
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(48),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.error_outline, color: Palette.danger, size: 96),
              const SizedBox(height: 24),
              Text(
                title,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  color: Palette.text,
                  fontSize: 44,
                  fontWeight: FontWeight.w800,
                ),
              ),
              if (text != null) ...[
                const SizedBox(height: 16),
                Text(
                  text,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    color: Palette.textMuted,
                    fontSize: 26,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
