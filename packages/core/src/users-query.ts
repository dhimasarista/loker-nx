import type { Database } from "./database.js";
import {
  queryPage,
  type Page,
  type PageRequest,
  type PageSpec,
} from "./paging.js";
import type { User } from "./users.js";

type UserListRow = {
  id: string;
  email: string | null;
  nim: string | null;
  name: string;
  role: User["role"];
  created_at: string;
  must_change_password: number;
  disabled_at: string | null;
  barcode: string | null;
};

const LIKE = "LIKE ? ESCAPE '\\'";

const SPEC: PageSpec<UserListRow, User> = {
  select:
    "u.id, u.email, u.nim, u.name, u.role, u.created_at, u.must_change_password, u.disabled_at, u.barcode",
  from: "FROM users u",
  searchWhere: `(u.name ${LIKE} OR u.email ${LIKE} OR u.nim ${LIKE} OR u.barcode ${LIKE})`,
  searchParams: 4,
  sortColumns: {
    createdAt: "u.created_at",
    name: "u.name COLLATE NOCASE",
    email: "COALESCE(u.email, u.nim) COLLATE NOCASE",
    nim: "u.nim",
    role: "u.role",
  },
  defaultSort: "createdAt",
  defaultDir: "asc",
  tiebreak: "u.id",
  map: (r) => ({
    id: r.id,
    email: r.email,
    nim: r.nim,
    name: r.name,
    role: r.role,
    createdAt: r.created_at,
    mustChangePassword: r.must_change_password === 1,
    disabledAt: r.disabled_at,
    barcode: r.barcode ?? "",
  }),
};

/** One page of users, searched by name, email, NIM or barcode. Never returns hashes. */
export function queryUsers(db: Database, req: PageRequest): Page<User> {
  return queryPage(db, SPEC, req);
}

/** Most users the assign dialog offers; the list is a plain select. */
export const USER_OPTIONS_LIMIT = 200;

export type UserOption = {
  readonly id: string;
  readonly name: string;
  /** Email, else NIM. */
  readonly label: string;
};

/** Active users for pickers, by name, never more than the limit. */
export function listUserOptions(
  db: Database,
  limit = USER_OPTIONS_LIMIT,
): UserOption[] {
  const capped = Math.min(USER_OPTIONS_LIMIT, Math.max(1, Math.trunc(limit)));
  return db
    .prepare(
      `SELECT id, name, COALESCE(email, nim) AS label FROM users WHERE disabled_at IS NULL
       ORDER BY name COLLATE NOCASE, id LIMIT ?`,
    )
    .all(capped) as UserOption[];
}
