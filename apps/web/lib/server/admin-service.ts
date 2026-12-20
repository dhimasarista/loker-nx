import { MAX_LOCKERS } from "@loker/contracts";
import {
  appendAudit,
  countLockers,
  createLocker,
  regenerateBarcode,
  releaseLockerByAdmin,
  setLockerDisabled,
  setUserRole,
  updateLockerAddress,
  type Database,
  type Role,
  type User,
} from "@loker/core";
import { errorState, okState, type ActionState } from "@/lib/action-state";

type Admin = Pick<User, "id" | "role">;

const FORBIDDEN = errorState("Hanya admin yang boleh melakukan ini");

function isAdmin(user: Admin): boolean {
  return user.role === "admin";
}

export function adminSetDisabled(
  db: Database,
  admin: Admin,
  lockerId: string,
  disabled: boolean,
  now: Date,
): ActionState {
  if (!isAdmin(admin)) return FORBIDDEN;
  const result = setLockerDisabled(db, lockerId, disabled, admin.id, now);
  if (!result.ok) return errorState(result.message);
  return okState(
    disabled
      ? `Loker ${lockerId} dinonaktifkan`
      : `Loker ${lockerId} diaktifkan`,
  );
}

export function adminRelease(
  db: Database,
  admin: Admin,
  lockerId: string,
  now: Date,
): ActionState {
  if (!isAdmin(admin)) return FORBIDDEN;
  const result = releaseLockerByAdmin(db, lockerId, admin.id, now);
  return result.ok
    ? okState(`Loker ${lockerId} dilepas`)
    : errorState(result.message);
}

/** Issues a new barcode; the old one stops working at once. */
export function adminRegenerateBarcode(
  db: Database,
  admin: Admin,
  userId: string,
  now: Date,
): ActionState {
  if (!isAdmin(admin)) return FORBIDDEN;
  const result = regenerateBarcode(db, userId, admin, now);
  return result.ok
    ? okState(
        `Barcode baru untuk ${result.value.email}: ${result.value.barcode}`,
      )
    : errorState(result.message);
}

export type CreateLockerInput = {
  readonly id: string;
  readonly label: string;
  /** Register slot 0..5 (A01 = 0); the column keeps its old name. */
  readonly coil: number;
  /** Not used by register map v2; missing or not a number = the slot. */
  readonly doorInput?: number;
};

/** The forms no longer send a door input: it follows the slot. */
function doorInputOr(coil: number, doorInput: number | undefined): number {
  return doorInput === undefined || Number.isNaN(doorInput) ? coil : doorInput;
}

/** The Sistem page hides the add-locker form once the cabinet is full. */
export function lockerCapReached(db: Database): boolean {
  return countLockers(db) >= MAX_LOCKERS;
}

export function adminCreateLocker(
  db: Database,
  admin: Admin,
  input: CreateLockerInput,
  now: Date,
): ActionState {
  if (!isAdmin(admin)) return FORBIDDEN;
  const result = createLocker(
    db,
    {
      id: input.id.trim(),
      label: input.label,
      plcAddress: {
        coil: input.coil,
        doorInput: doorInputOr(input.coil, input.doorInput),
      },
    },
    admin.id,
    now,
  );
  return result.ok
    ? okState(`Loker ${result.value.id} dibuat`)
    : errorState(result.message);
}

function isRole(value: string): value is Role {
  return value === "user" || value === "admin";
}

export function adminSetRole(
  db: Database,
  admin: Admin,
  input: { readonly userId: string; readonly role: string },
  now: Date,
): ActionState {
  if (!isAdmin(admin)) return FORBIDDEN;
  if (!isRole(input.role)) return errorState("Peran tidak dikenal");
  const result = setUserRole(db, input.userId, input.role);
  if (!result.ok) return errorState(result.message);
  appendAudit(
    db,
    {
      actor: admin.id,
      action: "role_change",
      result: "ok",
      detail: `${result.value.email} -> ${input.role}`,
    },
    now,
  );
  return okState(`${result.value.email} sekarang ${input.role}`);
}

export type RewireInput = {
  readonly lockerId: string;
  readonly coil: number;
  readonly doorInput?: number;
};

export function adminRewire(
  db: Database,
  admin: Admin,
  input: RewireInput,
  now: Date,
): ActionState {
  if (!isAdmin(admin)) return FORBIDDEN;
  const result = updateLockerAddress(
    db,
    input.lockerId,
    { coil: input.coil, doorInput: doorInputOr(input.coil, input.doorInput) },
    admin.id,
    now,
  );
  return result.ok
    ? okState(
        `${input.lockerId}: slot ${input.coil}. Koneksi PLC memuat dalam 5 detik.`,
      )
    : errorState(result.message);
}
