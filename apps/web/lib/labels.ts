import type { AssignmentPhase, LockerStatus } from "@loker/contracts";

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

/** Where a held locker is in the two-scan flow (admin table). */
export const PHASE_LABEL: Readonly<Record<AssignmentPhase, string>> = {
  depositing: "Menyimpan",
  stored: "Tersimpan",
  retrieving: "Mengambil",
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
  barcode_regenerate: "Barcode baru",
  scan_assign: "Scan Simpan",
  scan_reopen: "Scan Simpan ulang",
  scan_retrieve: "Scan Ambil",
  scan_denied: "Scan ditolak",
  door_stored: "Pintu tertutup, tersimpan",
  door_released: "Pintu tertutup, dilepas",
  help_save: "Change HMI help",
  plc_client_approve: "Approve PLC client",
  plc_client_reject: "Reject PLC client",
  plc_client_revoke: "Revoke PLC client",
  plc_settings_save: "Change PLC connection",
};

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABEL[action] ?? action;
}
