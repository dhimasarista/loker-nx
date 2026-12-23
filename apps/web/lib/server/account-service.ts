import { userLabel } from "@/lib/identity";
import {
  adminResetPassword,
  changePassword,
  setUserDisabled,
  type Database,
  type User,
} from "@loker/core";
import { errorState, okState, type ActionState } from "@/lib/action-state";

export type ChangePasswordInput = {
  readonly currentPassword: string;
  readonly newPassword: string;
  readonly confirm: string;
};

export async function performChangePassword(
  db: Database,
  user: Pick<User, "id">,
  sessionToken: string,
  input: ChangePasswordInput,
  now: Date,
): Promise<ActionState> {
  if (input.newPassword !== input.confirm) {
    return errorState("Konfirmasi password tidak sama");
  }
  const result = await changePassword(
    db,
    {
      userId: user.id,
      currentPassword: input.currentPassword,
      newPassword: input.newPassword,
      keepToken: sessionToken,
    },
    now,
  );
  if (!result.ok) return errorState(result.message);
  const others = result.value.signedOut;
  return okState(
    others > 0
      ? `Password diganti. ${others} perangkat lain sudah dikeluarkan.`
      : "Password diganti.",
  );
}

/** Carries the temporary password back to the admin's dialog, once. */
export type TempPasswordState =
  | ActionState
  | {
      readonly status: "issued";
      readonly label: string;
      readonly tempPassword: string;
    };

export async function performAdminResetPassword(
  db: Database,
  admin: Pick<User, "id" | "role">,
  userId: string,
  now: Date,
): Promise<TempPasswordState> {
  const result = await adminResetPassword(db, admin, userId, now);
  if (!result.ok) return errorState(result.message);
  return { status: "issued", ...result.value };
}

export function performSetUserDisabled(
  db: Database,
  admin: Pick<User, "id" | "role">,
  userId: string,
  disabled: boolean,
  now: Date,
): ActionState {
  const result = setUserDisabled(db, admin, userId, disabled, now);
  if (!result.ok) return errorState(result.message);
  return okState(
    disabled
      ? `${userLabel(result.value)} dinonaktifkan`
      : `${userLabel(result.value)} diaktifkan`,
  );
}
