import 'package:flutter_test/flutter_test.dart';
import 'package:loker_kiosk/api/sse_parser.dart';

List<SseEvent> eventsOf(List<SseFrame> frames) =>
    frames.whereType<SseEvent>().toList();

void main() {
  group('SseParser', () {
    test('parses a named event with id', () {
      final frames = SseParser().add(
        'event: snapshot\nid: 7\ndata: {"a":1}\n\n',
      );

      final events = eventsOf(frames);
      expect(events, hasLength(1));
      expect(events.single.event, 'snapshot');
      expect(events.single.data, '{"a":1}');
      expect(events.single.id, '7');
    });

    test('joins multi-line data with newlines', () {
      final frames = SseParser().add('data: line one\ndata:line two\ndata\n\n');

      expect(eventsOf(frames).single.data, 'line one\nline two\n');
    });

    test('defaults the event type to message', () {
      final frames = SseParser().add('data: x\n\n');

      expect(eventsOf(frames).single.event, 'message');
    });

    test('emits comments and does not dispatch them as events', () {
      final frames = SseParser().add(': ping\n\n');

      expect(frames, hasLength(1));
      expect(frames.single, isA<SseComment>());
      expect((frames.single as SseComment).text, 'ping');
    });

    test('handles CRLF and bare CR line endings', () {
      final parser = SseParser();

      final crlf = parser.add('event: door\r\ndata: a\r\n\r\n');
      final cr = parser.add('event: door\rdata: b\r\r');

      expect(eventsOf(crlf).single.data, 'a');
      expect(eventsOf(cr).single.data, 'b');
    });

    test('handles CRLF split across chunks without an extra blank line', () {
      final parser = SseParser();

      final first = parser.add('data: a\r');
      final second = parser.add('\ndata: b\r\n\r\n');

      expect(first, isEmpty);
      expect(eventsOf(second).single.data, 'a\nb');
    });

    test('reassembles fields split across chunks', () {
      final parser = SseParser();

      expect(parser.add('ev'), isEmpty);
      expect(parser.add('ent: snap'), isEmpty);
      expect(parser.add('shot\ndata: {"x"'), isEmpty);
      final frames = parser.add(':1}\n\n');

      final event = eventsOf(frames).single;
      expect(event.event, 'snapshot');
      expect(event.data, '{"x":1}');
    });

    test('keeps the last event id across events and allows reset', () {
      final parser = SseParser();

      final a = eventsOf(parser.add('id: 5\ndata: a\n\n')).single;
      final b = eventsOf(parser.add('data: b\n\n')).single;
      final c = eventsOf(parser.add('id\ndata: c\n\n')).single;

      expect(a.id, '5');
      expect(b.id, '5');
      expect(c.id, isNull);
      expect(parser.lastEventId, isNull);
    });

    test('ignores ids containing NUL', () {
      final parser = SseParser()..add('id: 3\n\n');

      parser.add('id: 4\u0000\ndata: x\n\n');

      expect(parser.lastEventId, '3');
    });

    test('does not dispatch an event without data but resets its type', () {
      final parser = SseParser();

      final empty = parser.add('event: door\n\n');
      final next = eventsOf(parser.add('data: x\n\n')).single;

      expect(empty, isEmpty);
      expect(next.event, 'message');
    });

    test('strips only one leading space from values', () {
      final frames = SseParser().add('data:   spaced\n\n');

      expect(eventsOf(frames).single.data, '  spaced');
    });

    test('strips a leading BOM and ignores unknown fields', () {
      final frames = SseParser().add('﻿foo: bar\ndata: x\n\n');

      expect(eventsOf(frames).single.data, 'x');
    });

    test('reads retry only when it is all digits', () {
      final parser = SseParser()..add('retry: 2500\n');
      expect(parser.retryMs, 2500);

      parser.add('retry: 12a\n');
      expect(parser.retryMs, 2500);
    });

    test('drops an unterminated event at the end of input', () {
      final frames = SseParser().add('data: never finished\n');

      expect(frames, isEmpty);
    });

    test('rejects absurdly long lines', () {
      final parser = SseParser(maxLineLength: 10);

      expect(() => parser.add('data: 0123456789'), throwsFormatException);
    });
  });
}
