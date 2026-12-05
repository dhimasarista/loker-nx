import 'package:flutter/foundation.dart';

/// One unit parsed from a `text/event-stream`.
sealed class SseFrame {
  const SseFrame();
}

/// A dispatched event. [id] is the last event id seen on the stream so far
/// (SSE semantics: it persists across events until changed).
@immutable
final class SseEvent extends SseFrame {
  const SseEvent({required this.event, required this.data, this.id});

  final String event;
  final String data;
  final String? id;
}

/// A comment line such as `: ping`.
@immutable
final class SseComment extends SseFrame {
  const SseComment(this.text);

  final String text;
}

/// Incremental parser following the WHATWG event-stream rules: LF, CR and
/// CRLF line endings (also split across chunks), multi-line `data:`, `id:`,
/// `event:`, `retry:`, comments, a leading BOM.
class SseParser {
  SseParser({this.maxLineLength = 1 << 20});

  final int maxLineLength;

  String _partial = '';
  bool _pendingCr = false;
  bool _started = false;
  String _eventType = '';
  final StringBuffer _data = StringBuffer();
  bool _hasData = false;
  String _lastEventId = '';
  int? _retryMs;

  String? get lastEventId => _lastEventId.isEmpty ? null : _lastEventId;

  /// Reconnection time the server asked for, if any.
  int? get retryMs => _retryMs;

  /// Feeds a decoded text chunk and returns the frames it completed.
  List<SseFrame> add(String chunk) {
    final out = <SseFrame>[];
    var text = chunk;
    if (!_started && text.isNotEmpty) {
      _started = true;
      if (text.startsWith('﻿')) text = text.substring(1);
    }
    if (_pendingCr && text.isNotEmpty) {
      _pendingCr = false;
      if (text.startsWith('\n')) text = text.substring(1);
    }
    var start = 0;
    for (var i = 0; i < text.length; i++) {
      final unit = text.codeUnitAt(i);
      if (unit != 0x0A && unit != 0x0D) continue;
      final line = _partial + text.substring(start, i);
      _partial = '';
      _processLine(line, out);
      if (unit == 0x0D) {
        if (i + 1 >= text.length) {
          _pendingCr = true;
        } else if (text.codeUnitAt(i + 1) == 0x0A) {
          i++;
        }
      }
      start = i + 1;
    }
    _partial += text.substring(start);
    if (_partial.length > maxLineLength) {
      throw const FormatException('SSE line too long');
    }
    return out;
  }

  void _processLine(String line, List<SseFrame> out) {
    if (line.isEmpty) {
      _dispatch(out);
      return;
    }
    if (line.startsWith(':')) {
      out.add(SseComment(_stripSpace(line.substring(1))));
      return;
    }
    final colon = line.indexOf(':');
    final field = colon < 0 ? line : line.substring(0, colon);
    final value = colon < 0 ? '' : _stripSpace(line.substring(colon + 1));
    switch (field) {
      case 'event':
        _eventType = value;
      case 'data':
        _data
          ..write(value)
          ..write('\n');
        _hasData = true;
      case 'id':
        if (!value.contains('\u0000')) _lastEventId = value;
      case 'retry':
        final ms = int.tryParse(value);
        if (ms != null && ms >= 0 && RegExp(r'^\d+$').hasMatch(value)) {
          _retryMs = ms;
        }
    }
  }

  void _dispatch(List<SseFrame> out) {
    if (_hasData) {
      final data = _data.toString();
      out.add(
        SseEvent(
          event: _eventType.isEmpty ? 'message' : _eventType,
          data: data.substring(0, data.length - 1),
          id: lastEventId,
        ),
      );
    }
    _data.clear();
    _hasData = false;
    _eventType = '';
  }

  static String _stripSpace(String value) =>
      value.startsWith(' ') ? value.substring(1) : value;
}
