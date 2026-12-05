import 'package:flutter/material.dart';

import '../api/models.dart';
import 'labels.dart';
import 'locker_tile.dart';
import 'palette.dart';

const double _spacing = 12;

/// Tiles below this height become hard to read from 1-2 m; the grid scrolls
/// instead of shrinking further.
const double _minTileHeight = 120;

/// Header with the available count and a grid that fits every locker on
/// screen when it can.
class LockerGrid extends StatelessWidget {
  const LockerGrid({
    super.key,
    required this.lockers,
    required this.highlighted,
  });

  final List<Locker> lockers;
  final Set<String> highlighted;

  @override
  Widget build(BuildContext context) {
    final available = lockers
        .where((l) => l.status == LockerStatus.available)
        .length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          Labels.availableCount(available),
          style: const TextStyle(
            color: Palette.text,
            fontSize: 44,
            fontWeight: FontWeight.w800,
          ),
        ),
        const SizedBox(height: 16),
        Expanded(
          child: lockers.isEmpty
              ? const Center(
                  child: Text(
                    Labels.noLockers,
                    style: TextStyle(color: Palette.textMuted, fontSize: 32),
                  ),
                )
              : LayoutBuilder(builder: _buildGrid),
        ),
      ],
    );
  }

  Widget _buildGrid(BuildContext context, BoxConstraints constraints) {
    final fit = GridFit.compute(
      count: lockers.length,
      width: constraints.maxWidth,
      height: constraints.maxHeight,
      spacing: _spacing,
      minTileHeight: _minTileHeight,
    );
    return GridView.builder(
      physics: fit.scrolls
          ? const ClampingScrollPhysics()
          : const NeverScrollableScrollPhysics(),
      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: fit.columns,
        mainAxisSpacing: _spacing,
        crossAxisSpacing: _spacing,
        childAspectRatio: fit.aspectRatio,
      ),
      itemCount: lockers.length,
      itemBuilder: (context, i) => LockerTile(
        locker: lockers[i],
        highlighted: highlighted.contains(lockers[i].id),
      ),
    );
  }
}

/// Column count and tile shape that make tiles as large as possible.
@immutable
class GridFit {
  const GridFit({
    required this.columns,
    required this.aspectRatio,
    required this.scrolls,
  });

  static const double _minAspect = 0.9;
  static const double _maxAspect = 2.0;

  factory GridFit.compute({
    required int count,
    required double width,
    required double height,
    required double spacing,
    required double minTileHeight,
  }) {
    var best = const GridFit(columns: 1, aspectRatio: 1.4, scrolls: true);
    var bestScore = -1.0;
    for (var columns = 1; columns <= count; columns++) {
      final rows = (count / columns).ceil();
      final tileW = (width - spacing * (columns - 1)) / columns;
      final tileH = (height - spacing * (rows - 1)) / rows;
      if (tileW <= 0 || tileH < minTileHeight) continue;
      final aspect = (tileW / tileH).clamp(_minAspect, _maxAspect);
      final usedH = tileW / aspect;
      final score = tileW < usedH ? tileW : usedH;
      if (score > bestScore) {
        bestScore = score;
        best = GridFit(columns: columns, aspectRatio: aspect, scrolls: false);
      }
    }
    if (bestScore > 0) return best;
    final columns = (width / (minTileHeight * 1.4)).floor().clamp(1, count);
    return GridFit(columns: columns, aspectRatio: 1.4, scrolls: true);
  }

  final int columns;
  final double aspectRatio;
  final bool scrolls;
}
