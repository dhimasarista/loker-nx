import {
  approvePlcClient,
  rejectPlcClient,
  revokePlcClient,
  type Database,
  type PlcClient,
  type Result,
  type User,
} from "@loker/core";
import { errorState, okState, type ActionState } from "@/lib/action-state";

type Admin = Pick<User, "id" | "role">;

export type PlcClientDecision = "approve" | "reject" | "revoke";

const DECIDE: Record<
  PlcClientDecision,
  {
    run: (
      db: Database,
      ip: string,
      actor: string,
      now: Date,
    ) => Result<PlcClient>;
    done: string;
  }
> = {
  approve: { run: approvePlcClient, done: "disetujui" },
  reject: { run: rejectPlcClient, done: "ditolak" },
  revoke: { run: revokePlcClient, done: "dicabut izinnya" },
};

/** Same shape as the other admin services: role check, then the core call. */
export function adminDecidePlcClient(
  db: Database,
  admin: Admin,
  decision: PlcClientDecision,
  ip: string,
  now: Date,
): ActionState {
  if (admin.role !== "admin") {
    return errorState("Hanya admin yang boleh melakukan ini");
  }
  const step = DECIDE[decision];
  const result = step.run(db, ip, admin.id, now);
  return result.ok
    ? okState(`Client ${ip} ${step.done}`)
    : errorState(result.message);
}
