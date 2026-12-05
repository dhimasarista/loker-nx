import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';

const String apiBaseKey = 'LOKER_API_BASE';
const String tokenKey = 'KIOSK_TOKEN';
const String defaultApiBase = 'http://localhost:3000';
const String configFileName = 'kiosk.json';

/// The server rejects shorter tokens (runtime contract: minimum 32 chars).
const int minTokenLength = 32;

@immutable
class KioskConfig {
  const KioskConfig({required this.apiBase, required this.token});

  final Uri apiBase;
  final String token;
}

sealed class ConfigResult {
  const ConfigResult();
}

final class ConfigOk extends ConfigResult {
  const ConfigOk(this.config);
  final KioskConfig config;
}

final class ConfigError extends ConfigResult {
  const ConfigError(this.message);
  final String message;
}

/// Resolves config with precedence: dart-define, process environment, then
/// `kiosk.json` text. Pure so it can be tested without touching the disk.
ConfigResult resolveConfig({
  required Map<String, String> defines,
  required Map<String, String> environment,
  String? fileText,
}) {
  final Map<String, String> file;
  try {
    file = _parseFile(fileText);
  } on FormatException catch (e) {
    return ConfigError('$configFileName tidak valid: ${e.message}');
  }

  String? pick(String key) =>
      _nonEmpty(defines[key]) ??
      _nonEmpty(environment[key]) ??
      _nonEmpty(file[key]);

  final token = pick(tokenKey);
  if (token == null) {
    return const ConfigError(
      '$tokenKey belum diatur. Isi lewat --dart-define, environment, '
      'atau $configFileName di samping aplikasi.',
    );
  }
  if (token.length < minTokenLength) {
    return const ConfigError(
      '$tokenKey terlalu pendek (minimal $minTokenLength karakter).',
    );
  }

  final rawBase = pick(apiBaseKey) ?? defaultApiBase;
  final base = Uri.tryParse(rawBase);
  final isHttp =
      base != null && (base.isScheme('http') || base.isScheme('https'));
  if (!isHttp || base.host.isEmpty) {
    return ConfigError('$apiBaseKey tidak valid: "$rawBase"');
  }
  return ConfigOk(KioskConfig(apiBase: base, token: token));
}

/// Reads dart-defines, `Platform.environment` and `kiosk.json` next to the
/// executable.
Future<ConfigResult> loadConfig() async {
  const defines = {
    apiBaseKey: String.fromEnvironment(apiBaseKey),
    tokenKey: String.fromEnvironment(tokenKey),
  };
  final exeDir = File(Platform.resolvedExecutable).parent.path;
  final file = File('$exeDir${Platform.pathSeparator}$configFileName');
  String? fileText;
  try {
    if (await file.exists()) fileText = await file.readAsString();
  } on FileSystemException catch (e) {
    return ConfigError('$configFileName tidak bisa dibaca: ${e.message}');
  }
  return resolveConfig(
    defines: defines,
    environment: Platform.environment,
    fileText: fileText,
  );
}

Map<String, String> _parseFile(String? text) {
  if (text == null || text.trim().isEmpty) return const {};
  final decoded = jsonDecode(text);
  if (decoded is! Map<String, dynamic>) {
    throw const FormatException('isi harus objek JSON');
  }
  final result = <String, String>{};
  for (final key in const [apiBaseKey, tokenKey]) {
    final value = decoded[key];
    if (value == null) continue;
    if (value is! String) throw FormatException('$key harus string');
    result[key] = value;
  }
  return Map.unmodifiable(result);
}

String? _nonEmpty(String? value) {
  final trimmed = value?.trim();
  return (trimmed == null || trimmed.isEmpty) ? null : trimmed;
}
