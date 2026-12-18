import type { LockerStatus } from "@loker/contracts";

import type { Database } from "./database.js";
import {
  expireAssignments,
  type DoorState,
  type LockerView,
} from "./lockers.js";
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
  ends_at: string | null;
};

const LIKE = "LIKE ? ESCAPE '\\'";

const SPEC: PageSpec<LockerListRow, LockerView> = {
  select:
    "l.id, l.label, l.status, l.door, l.coil, l.door_input, u.email AS holder, a.ends_at",
  from: `FROM lockers l
    LEFT JOIN assignments a ON a.locker_id = l.id AND a.status = 'active'
    LEFT JOIN users u ON u.id = a.user_id`,
  searchWhere: `(l.id ${LIKE} OR l.label ${LIKE} OR u.email ${LIKE})`,
  searchParams: 3,
  sortColumns: {
    id: "l.id",
    label: "l.label COLLATE NOCASE",
    status: "l.status",
    endsAt: "a.ends_at",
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
    endsAt: r.ends_at,
  }),
};

/** One page of lockers for the admin table, searched by id, label or holder. */
export function queryLockers(
  db: Database,
  req: PageRequest,
  now: Date,
): Page<LockerView> {
  expireAssignments(db, now);
  return queryPage(db, SPEC, req);
}
