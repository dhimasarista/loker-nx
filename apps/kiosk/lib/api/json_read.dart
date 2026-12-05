// Small strict readers for contract JSON. Every failure is a FormatException.

Map<String, dynamic> asObject(Object? value, String what) {
  if (value is Map<String, dynamic>) return value;
  throw FormatException('$what: expected an object');
}

String readString(Map<String, dynamic> json, String key) {
  final value = json[key];
  if (value is String && value.isNotEmpty) return value;
  throw FormatException('"$key": expected a non-empty string');
}

String? readNullableString(Map<String, dynamic> json, String key) {
  final value = json[key];
  if (value == null) return null;
  if (value is String) return value;
  throw FormatException('"$key": expected a string or null');
}

bool readBool(Map<String, dynamic> json, String key) {
  final value = json[key];
  if (value is bool) return value;
  throw FormatException('"$key": expected a boolean');
}

int readInt(Map<String, dynamic> json, String key) {
  final value = json[key];
  if (value is int) return value;
  throw FormatException('"$key": expected an integer');
}

DateTime readTimestamp(Map<String, dynamic> json, String key) {
  final parsed = DateTime.tryParse(readString(json, key));
  if (parsed != null) return parsed;
  throw FormatException('"$key": expected an ISO timestamp');
}

List<Object?> readList(Map<String, dynamic> json, String key) {
  final value = json[key];
  if (value is List) return value;
  throw FormatException('"$key": expected a list');
}

T readEnum<T extends Enum>(
  Map<String, dynamic> json,
  String key,
  Map<String, T> byWire,
) {
  final raw = readString(json, key);
  final value = byWire[raw];
  if (value != null) return value;
  throw FormatException('"$key": unknown value "$raw"');
}
