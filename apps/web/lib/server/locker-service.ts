import { bookLockerRequestSchema, MAX_BOOKING_DAYS } from "@loker/contracts";
import {
  assignLocker,
  extendOwnAssignment,
  releaseOwnLocker,
  type Database,
  type User,
} from "@loker/core";
import { errorState, okState, type ActionState } from "@/lib/action-state";

export type BookInput = { readonly lockerId: string; readonly days: number };

export function bookLocker(
  db: Database,
  user: Pick<User, "id">,
  input: BookInput,
  now: Date,
): ActionState {
  const parsed = bookLockerRequestSchema.safeParse(input);
  if (!parsed.success) {
    return errorState(
      `Pilih loker dan lama pakai 1 sampai ${MAX_BOOKING_DAYS} hari`,
    );
  }
  const result = assignLocker(
    db,
    { userId: user.id, actor: user.id, ...parsed.data },
    now,
  );
  return result.ok
    ? okState(`${result.value.lockerLabel} sekarang milikmu`)
    : errorState(result.message);
}

export function releaseOwn(
  db: Database,
  user: Pick<User, "id">,
  now: Date,
): ActionState {
  const result = releaseOwnLocker(db, user.id, now);
  return result.ok
    ? okState(`Loker ${result.value.lockerId} sudah dilepas`)
    : errorState(result.message);
}

export function extendOwn(
  db: Database,
  user: Pick<User, "id">,
  days: number,
  now: Date,
): ActionState {
  const result = extendOwnAssignment(db, user.id, days, now);
  return result.ok
    ? okState(`${result.value.lockerLabel} diperpanjang ${days} hari`)
    : errorState(result.message);
}
