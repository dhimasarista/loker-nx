"use server";

import type { User } from "@loker/core";
import { revalidatePath } from "next/cache";
import { errorState, type ActionState } from "@/lib/action-state";
import {
  adminAssign,
  adminCreateLocker,
  adminRelease,
  adminRewire,
  adminSetDisabled,
  adminSetRole,
} from "@/lib/server/admin-service";
import {
  performAdminResetPassword,
  performSetUserDisabled,
  type TempPasswordState,
} from "@/lib/server/account-service";
import { getDb } from "@/lib/server/db";
import { formInt, formText } from "@/lib/server/form-data";
import { MUST_CHANGE_MESSAGE, getReadyUser } from "@/lib/server/session";

function readyError(error: "signed_out" | "must_change"): ActionState {
  return errorState(
    error === "signed_out"
      ? "Sesi berakhir, silakan masuk lagi"
      : MUST_CHANGE_MESSAGE,
  );
}

type AdminTask = (user: User, formData: FormData, now: Date) => ActionState;

async function runAsAdmin(
  formData: FormData,
  task: AdminTask,
): Promise<ActionState> {
  const ready = await getReadyUser();
  if ("error" in ready) return readyError(ready.error);
  const state = task(ready.user, formData, new Date());
  revalidatePath("/app/dashboard");
  revalidatePath("/app/system");
  return state;
}

export async function setLockerDisabledAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAsAdmin(formData, (user, data, now) =>
    adminSetDisabled(
      getDb(),
      user,
      formText(data, "lockerId"),
      formText(data, "disabled") === "true",
      now,
    ),
  );
}

export async function adminReleaseAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAsAdmin(formData, (user, data, now) =>
    adminRelease(getDb(), user, formText(data, "lockerId"), now),
  );
}

export async function adminAssignAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAsAdmin(formData, (user, data, now) =>
    adminAssign(
      getDb(),
      user,
      {
        userId: formText(data, "userId"),
        lockerId: formText(data, "lockerId"),
        days: formInt(data, "days"),
      },
      now,
    ),
  );
}

export async function createLockerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAsAdmin(formData, (user, data, now) =>
    adminCreateLocker(
      getDb(),
      user,
      {
        id: formText(data, "id"),
        label: formText(data, "label"),
        coil: formInt(data, "coil"),
        doorInput: formInt(data, "doorInput"),
      },
      now,
    ),
  );
}

export async function setUserRoleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAsAdmin(formData, (user, data, now) =>
    adminSetRole(
      getDb(),
      user,
      { userId: formText(data, "userId"), role: formText(data, "role") },
      now,
    ),
  );
}

export async function rewireLockerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAsAdmin(formData, (user, data, now) =>
    adminRewire(
      getDb(),
      user,
      {
        lockerId: formText(data, "lockerId"),
        coil: formInt(data, "coil"),
        doorInput: formInt(data, "doorInput"),
      },
      now,
    ),
  );
}

export async function setUserDisabledAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAsAdmin(formData, (user, data, now) =>
    performSetUserDisabled(
      getDb(),
      user,
      formText(data, "userId"),
      formText(data, "disabled") === "true",
      now,
    ),
  );
}

export async function resetUserPasswordAction(
  _prev: TempPasswordState,
  formData: FormData,
): Promise<TempPasswordState> {
  const ready = await getReadyUser();
  if ("error" in ready) return readyError(ready.error);
  const state = await performAdminResetPassword(
    getDb(),
    ready.user,
    formText(formData, "userId"),
    new Date(),
  );
  revalidatePath("/app/dashboard");
  return state;
}
