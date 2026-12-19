import type { LockerStatus } from "@loker/contracts";

export type DoorState = "open" | "closed" | "unknown";

export const LOCKER_STATUS_LABEL: Readonly<Record<LockerStatus, string>> = {
  available: "Tersedia",
  assigned: "Dipakai",
  disabled: "Nonaktif",
};

export const DOOR_LABEL: Readonly<Record<DoorState, string>> = {
  open: "Terbuka",
  closed: "Tertutup",
  unknown: "Tidak diketahui",
};

export const ROLE_LABEL = { user: "Pengguna", admin: "Admin" } as const;

const TIME_FORMAT = new Intl.DateTimeFormat("id-ID", {
  hour: "2-digit",
  minute: "2-digit",
});

const DATE_TIME_FORMAT = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** HH:MM in the server's time zone (the site's local time). */
export function formatTime(iso: string): string {
  return TIME_FORMAT.format(new Date(iso));
}

export function formatDateTime(iso: string | null): string {
  return iso ? DATE_TIME_FORMAT.format(new Date(iso)) : "-";
}

/** Audit actions with a friendlier name; others show the raw action. */
const AUDIT_ACTION_LABEL: Readonly<Record<string, string>> = {
  extend: "Perpanjang",
  plc_client_approve: "Setujui client PLC",
  plc_client_reject: "Tolak client PLC",
  plc_client_revoke: "Cabut izin client PLC",
  plc_settings_save: "Ubah koneksi PLC",
  presence_settings_save: "Ubah bukti kehadiran",
};

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABEL[action] ?? action;
}
