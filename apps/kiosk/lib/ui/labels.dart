import '../api/models.dart';

/// Indonesian copy shown on the kiosk.
abstract final class Labels {
  static const String scanCaption = 'Pindai untuk pakai atau buka loker';
  static const String deviceOffline = 'Perangkat loker offline';
  static const String serverUnreachable = 'Tidak terhubung ke server';
  static const String unauthorized = 'Token kiosk salah, periksa konfigurasi';
  static const String configErrorTitle = 'Konfigurasi kiosk belum benar';
  static const String loadingLockers = 'Memuat data loker...';
  static const String loadingQr = 'Memuat QR...';
  static const String linkLive = 'Terhubung ke server';
  static const String linkConnecting = 'Menghubungkan ke server...';
  static const String linkReconnecting = 'Menyambung ulang ke server...';
  static const String noLockers = 'Belum ada loker';

  static String wifi(String name) => 'Sambungkan ke Wi-Fi: $name';

  static String availableCount(int n) => '$n loker tersedia';

  static String status(LockerStatus status) => switch (status) {
    LockerStatus.available => 'Tersedia',
    LockerStatus.assigned => 'Dipakai',
    LockerStatus.disabled => 'Nonaktif',
  };

  static String door(DoorState door) => switch (door) {
    DoorState.open => 'Terbuka',
    DoorState.closed => 'Tertutup',
    DoorState.unknown => 'Belum terbaca',
  };
}

const List<String> _days = [
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
  'Minggu',
];

const List<String> _months = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

String _two(int n) => n.toString().padLeft(2, '0');

/// `14:05`
String formatTime(DateTime t) => '${_two(t.hour)}:${_two(t.minute)}';

/// `14:05:09`
String formatTimeSeconds(DateTime t) => '${formatTime(t)}:${_two(t.second)}';

/// `Sabtu, 5 Desember 2026`
String formatDate(DateTime t) =>
    '${_days[t.weekday - 1]}, ${t.day} ${_months[t.month - 1]} ${t.year}';
