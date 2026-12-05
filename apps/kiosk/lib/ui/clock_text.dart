import 'dart:async';

import 'package:flutter/material.dart';

import 'labels.dart';
import 'palette.dart';

/// Time and date, ticking every second.
class ClockText extends StatefulWidget {
  const ClockText({super.key, this.now = DateTime.now});

  final DateTime Function() now;

  @override
  State<ClockText> createState() => _ClockTextState();
}

class _ClockTextState extends State<ClockText> {
  late DateTime _time = widget.now();
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      setState(() => _time = widget.now());
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Text(
          formatTime(_time),
          style: const TextStyle(
            color: Palette.text,
            fontSize: 56,
            fontWeight: FontWeight.w800,
            fontFeatures: [FontFeature.tabularFigures()],
          ),
        ),
        Text(
          formatDate(_time),
          textAlign: TextAlign.center,
          style: const TextStyle(color: Palette.textMuted, fontSize: 22),
        ),
      ],
    );
  }
}
