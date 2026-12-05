import 'package:flutter/material.dart';

import '../api/models.dart';
import 'labels.dart';
import 'palette.dart';

class LockerTile extends StatelessWidget {
  const LockerTile({super.key, required this.locker, this.highlighted = false});

  final Locker locker;
  final bool highlighted;

  @override
  Widget build(BuildContext context) {
    final isAvailable = locker.status == LockerStatus.available;
    final isOpen = locker.door == DoorState.open;
    final borderColor = highlighted
        ? Palette.highlight
        : (isOpen ? Palette.doorOpen : Colors.transparent);
    final foreground = locker.status == LockerStatus.disabled
        ? Palette.textMuted
        : Palette.text;

    return AnimatedContainer(
      duration: const Duration(milliseconds: 250),
      decoration: BoxDecoration(
        color: _background(locker.status),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: borderColor, width: 5),
      ),
      padding: const EdgeInsets.all(10),
      child: FittedBox(
        fit: BoxFit.scaleDown,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              locker.label,
              style: TextStyle(
                color: foreground,
                fontSize: 34,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              Labels.status(locker.status),
              style: TextStyle(
                color: foreground,
                fontSize: 28,
                fontWeight: isAvailable ? FontWeight.w800 : FontWeight.w600,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              'Pintu: ${Labels.door(locker.door)}',
              style: TextStyle(
                color: isOpen ? Palette.doorOpen : Palette.textMuted,
                fontSize: 22,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
      ),
    );
  }

  static Color _background(LockerStatus status) => switch (status) {
    LockerStatus.available => Palette.available,
    LockerStatus.assigned => Palette.assigned,
    LockerStatus.disabled => Palette.disabled,
  };
}
