import {
  HELP_FIELDS,
  saveHelpSettings,
  type Database,
  type HelpSettings,
  type User,
} from "@loker/core";
import { errorState, okState, type ActionState } from "@/lib/action-state";

type Admin = Pick<User, "id" | "role">;

/** Form field values keyed like HelpSettings; anything missing is blank. */
export function helpFromForm(get: (key: string) => string): HelpSettings {
  const out: Record<string, string> = {};
  for (const field of HELP_FIELDS) out[field] = get(field);
  return out as HelpSettings;
}

/** Admin only. Core validates and writes the help_save audit row. */
export function adminSaveHelp(
  db: Database,
  admin: Admin,
  values: HelpSettings,
  now: Date,
): ActionState {
  if (admin.role !== "admin") return errorState("Admins only");
  const result = saveHelpSettings(db, values, admin.id, now);
  if (!result.ok) return errorState(result.message);
  return okState("Help saved, the HMI shows it within a few seconds");
}
