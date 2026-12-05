import 'package:flutter/material.dart';

/// Dark, high-contrast colors for reading at 1-2 m.
abstract final class Palette {
  static const Color background = Color(0xFF0E1216);
  static const Color surface = Color(0xFF1A2027);
  static const Color text = Color(0xFFF4F6F8);
  static const Color textMuted = Color(0xFFB4BEC8);

  static const Color available = Color(0xFF1F9D55);
  static const Color assigned = Color(0xFF3A4654);
  static const Color disabled = Color(0xFF23282E);

  static const Color doorOpen = Color(0xFFFFB020);
  static const Color highlight = Color(0xFFFFD54F);

  static const Color danger = Color(0xFFC62828);
  static const Color ok = Color(0xFF43A047);
  static const Color warn = Color(0xFFFFA000);
}
