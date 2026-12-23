import type { AssignmentPhase, LockerStatus } from "@loker/contracts";

import type { Database } from "./database.js";
import type { DoorState, LockerView } from "./lockers.js";
import {
  queryPage,
  type Page,
  type PageRequest,
  type PageSpec,
} from "./paging.js";

type LockerListRow = {
  id: string;
  label: string;
  status: LockerStatus;
  door: DoorState;
  coil: number;
  door_input: number;
  holder: string | null;
  phase: AssignmentPhase | null;
};

const LIKE = "LIKE ? ESCAPE '\\'";

const SPEC: PageSpec<LockerListRow, LockerView> = {
  select:
    "l.id, l.label, l.status, l.door, l.coil, l.door_input, COALESCE(u.email, u.nim) AS holder, a.phase",
  from: `FROM lockers l
    LEFT JOIN assignments a ON a.locker_id = l.id AND a.status = 'active'
    LEFT JOIN users u ON u.id = a.user_id`,
  searchWhere: `(l.id ${LIKE} OR l.label ${LIKE} OR u.email ${LIKE} OR u.nim ${LIKE})`,
  searchParams: 4,
  sortColumns: {
    id: "l.id",
    label: "l.label COLLATE NOCASE",
    status: "l.status",
    phase: "a.phase",
  },
  defaultSort: "id",
  defaultDir: "asc",
  tiebreak: "l.id",
  map: (r) => ({
    id: r.id,
    label: r.label,
    status: r.status,
    door: r.door,
    plcAddress: { coil: r.coil, doorInput: r.door_input },
    holder: r.holder,
    phase: r.phase,
  }),
};

/** One page of lockers for the admin table, searched by id, label or holder. */
export function queryLockers(db: Database, req: PageRequest): Page<LockerView> {
  return queryPage(db, SPEC, req);
}
