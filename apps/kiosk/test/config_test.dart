import 'package:flutter_test/flutter_test.dart';
import 'package:loker_kiosk/config.dart';

final String token = 'k' * 32;

void main() {
  group('resolveConfig', () {
    test('missing token is a config error', () {
      final result = resolveConfig(defines: const {}, environment: const {});

      expect(result, isA<ConfigError>());
      expect((result as ConfigError).message, contains('KIOSK_TOKEN'));
    });

    test('short token is a config error', () {
      final result = resolveConfig(
        defines: const {tokenKey: 'short'},
        environment: const {},
      );

      expect(result, isA<ConfigError>());
    });

    test('defaults the API base to localhost:3000', () {
      final result = resolveConfig(
        defines: const {},
        environment: {tokenKey: token},
      );

      final config = (result as ConfigOk).config;
      expect(config.apiBase.toString(), defaultApiBase);
      expect(config.token, token);
    });

    test('dart-define wins over environment, environment over file', () {
      final fileToken = 'f' * 32;
      final envToken = 'e' * 32;
      final file =
          '{"KIOSK_TOKEN": "$fileToken", "LOKER_API_BASE": "http://file:1"}';

      final fromEnv = resolveConfig(
        defines: const {tokenKey: '', apiBaseKey: ''},
        environment: {tokenKey: envToken},
        fileText: file,
      );
      final fromDefine = resolveConfig(
        defines: {tokenKey: token},
        environment: {tokenKey: envToken},
        fileText: file,
      );

      final envConfig = (fromEnv as ConfigOk).config;
      expect(envConfig.token, envToken);
      expect(envConfig.apiBase.toString(), 'http://file:1');
      expect((fromDefine as ConfigOk).config.token, token);
    });

    test('invalid kiosk.json is a config error', () {
      final notJson = resolveConfig(
        defines: {tokenKey: token},
        environment: const {},
        fileText: '{nope',
      );
      final wrongType = resolveConfig(
        defines: {tokenKey: token},
        environment: const {},
        fileText: '{"KIOSK_TOKEN": 5}',
      );

      expect(notJson, isA<ConfigError>());
      expect(wrongType, isA<ConfigError>());
    });

    test('rejects a non-http API base', () {
      final result = resolveConfig(
        defines: {tokenKey: token, apiBaseKey: 'ftp://server'},
        environment: const {},
      );

      expect(result, isA<ConfigError>());
    });
  });
}
