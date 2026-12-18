/** Plain-text emails in Indonesian. Plain text renders the same in every client. */

export type EmailContent = { readonly subject: string; readonly text: string };

const SIGNATURE = "\n\n-- \nSistem Loker (email otomatis, jangan dibalas)";

const TIME_FORMAT = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatWhen(date: Date): string {
  return TIME_FORMAT.format(date);
}

export function formatDuration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} menit`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} jam` : `${hours} jam ${rest} menit`;
}

export function passwordResetEmail(input: {
  readonly name: string;
  readonly url: string;
  readonly validMinutes: number;
}): EmailContent {
  return {
    subject: "Atur ulang password Loker",
    text:
      `Halo ${input.name},\n\n` +
      `Ada permintaan untuk mengatur ulang password akun Loker kamu. ` +
      `Buka tautan ini untuk membuat password baru:\n\n${input.url}\n\n` +
      `Tautan berlaku ${input.validMinutes} menit dan hanya bisa dipakai sekali. ` +
      `Kalau kamu tidak meminta ini, abaikan email ini; password kamu tidak berubah.` +
      SIGNATURE,
  };
}

export function plcOfflineEmail(input: {
  readonly since: Date;
  readonly reason: string;
  readonly endpoint: string;
}): EmailContent {
  return {
    subject: "[Loker] PLC tidak terhubung",
    text:
      `PLC loker tidak menjawab sejak ${formatWhen(input.since)}.\n\n` +
      `Alamat: ${input.endpoint}\nError: ${input.reason}\n\n` +
      `Selama offline, pengguna tidak bisa membuka loker dari HP. ` +
      `Cek kabel dan daya PLC, lalu lihat halaman Sistem di dashboard admin.` +
      SIGNATURE,
  };
}

export function plcOnlineEmail(input: {
  readonly downForMs: number;
  readonly endpoint: string;
}): EmailContent {
  return {
    subject: "[Loker] PLC terhubung kembali",
    text:
      `PLC loker di ${input.endpoint} sudah menjawab lagi ` +
      `setelah offline sekitar ${formatDuration(input.downForMs)}. ` +
      `Loker bisa dibuka seperti biasa.` +
      SIGNATURE,
  };
}

export function gatewayOfflineEmail(input: {
  readonly lastSeen: Date | null;
}): EmailContent {
  const seen = input.lastSeen
    ? `Heartbeat terakhir ${formatWhen(input.lastSeen)}.`
    : "Gateway belum pernah melapor sejak web berjalan.";
  return {
    subject: "[Loker] Gateway mati",
    text:
      `Service loker-gateway tidak mengirim heartbeat. ${seen}\n\n` +
      `Selama gateway mati, pintu tidak bisa dibuka dari HP dan status pintu tidak diperbarui. ` +
      `Cek di PC lokasi: Get-Service loker-gateway, dan log di data\\logs.` +
      SIGNATURE,
  };
}

export function gatewayOnlineEmail(input: {
  readonly downForMs: number;
}): EmailContent {
  return {
    subject: "[Loker] Gateway hidup kembali",
    text:
      `Service loker-gateway mengirim heartbeat lagi setelah mati sekitar ` +
      `${formatDuration(input.downForMs)}. Loker bisa dibuka seperti biasa.` +
      SIGNATURE,
  };
}

export function rentalEndingEmail(input: {
  readonly name: string;
  readonly lockerLabel: string;
  readonly endsAt: Date;
  readonly url?: string;
}): EmailContent {
  const link = input.url ? `\n\nBuka dashboard: ${input.url}` : "";
  return {
    subject: `[Loker] Masa pakai ${input.lockerLabel} segera habis`,
    text:
      `Halo ${input.name},\n\n` +
      `Masa pakai ${input.lockerLabel} berakhir pada ${formatWhen(input.endsAt)}. ` +
      `Ambil barangmu sebelum itu, atau tekan Perpanjang di dashboard bila masih perlu. ` +
      `Setelah waktu habis, loker kembali tersedia untuk orang lain.` +
      link +
      SIGNATURE,
  };
}

export function plcClientPendingEmail(input: {
  readonly ip: string;
  readonly unitId: number | null;
  readonly url?: string;
}): EmailContent {
  const unit = input.unitId === null ? "" : ` (unit id ${input.unitId})`;
  const link = input.url ? `\n\nBuka halaman Sistem: ${input.url}` : "";
  return {
    subject: `[Loker] Client PLC baru menunggu persetujuan: ${input.ip}`,
    text:
      `Ada client Modbus dari ${input.ip}${unit} yang mencoba terhubung ke gateway. ` +
      `Gateway tidak menjawabnya sampai ada yang menyetujui.\n\n` +
      `Kalau ini PLC loker kamu, setujui di halaman Sistem, bagian Permintaan koneksi PLC. ` +
      `Kalau kamu tidak mengenal alamat ini, tolak, dan cek apakah ada perangkat lain di jaringan PLC.` +
      link +
      SIGNATURE,
  };
}
