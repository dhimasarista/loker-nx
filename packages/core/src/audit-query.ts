import type { AuditEntry } from "./audit.js";
import type { Database } from "./database.js";
import {
  queryPage,
  type Page,
  type PageRequest,
  type PageSpec,
} from "./paging.js";

type AuditListRow = {
  id: number;
  actor: string;
  action: string;
  locker_id: string | null;
  result: string;
  detail: string | null;
  created_at: string;
};

const LIKE = "LIKE ? ESCAPE '\\'";

const SPEC: PageSpec<AuditListRow, AuditEntry> = {
  select: `a.id, COALESCE(u.email, u.nim, a.actor) AS actor, a.action, a.locker_id,
           a.result, a.detail, a.created_at`,
  from: "FROM audit_log a LEFT JOIN users u ON u.id = a.actor",
  searchWhere: `(COALESCE(u.email, u.nim, a.actor) ${LIKE} OR a.action ${LIKE}
    OR a.locker_id ${LIKE} OR a.result ${LIKE} OR a.detail ${LIKE})`,
  searchParams: 5,
  sortColumns: {
    time: "a.id",
    actor: "COALESCE(u.email, u.nim, a.actor) COLLATE NOCASE",
    action: "a.action",
    locker: "a.locker_id",
    result: "a.result",
  },
  defaultSort: "time",
  defaultDir: "desc",
  tiebreak: "a.id DESC",
  map: (r) => ({
    id: r.id,
    actor: r.actor,
    action: r.action,
    lockerId: r.locker_id,
    result: r.result,
    detail: r.detail,
    createdAt: r.created_at,
  }),
};

/** One page of the audit log, newest first. Never loads more than one page. */
export function queryAudit(db: Database, req: PageRequest): Page<AuditEntry> {
  return queryPage(db, SPEC, req);
}
