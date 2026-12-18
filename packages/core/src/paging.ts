import type { Database } from "./database.js";

/** Hard cap on rows per page, enforced here and never trusted from callers. */
export const MAX_PAGE_SIZE = 50;
export const DEFAULT_PAGE_SIZE = 10;
/** Longer search text is cut, so a pasted blob cannot become a huge pattern. */
export const MAX_SEARCH_LENGTH = 100;

export type SortDirection = "asc" | "desc";

/** Raw request values; anything may be missing, negative, fractional or NaN. */
export type PageRequest = {
  readonly q?: string;
  readonly page?: number;
  readonly size?: number;
  readonly sort?: string;
  readonly dir?: string;
};

export type Page<T> = {
  readonly items: T[];
  readonly total: number;
  /** 1-based, already clamped into 1..pageCount. */
  readonly page: number;
  readonly size: number;
  readonly pageCount: number;
  /** The trimmed search text that was applied. */
  readonly q: string;
  readonly sort: string;
  readonly dir: SortDirection;
};

/** Sortable keys mapped to the SQL expression behind them. */
export type SortColumns = Readonly<Record<string, string>>;

export type PageSpec<Row, T> = {
  /** Constant SQL, never built from user input. */
  readonly select: string;
  readonly from: string;
  /** Constant SQL condition with one `?` per entry of `searchParams`. */
  readonly searchWhere: string;
  /** How many `?` searchWhere holds, each bound to the same pattern. */
  readonly searchParams: number;
  readonly sortColumns: SortColumns;
  readonly defaultSort: string;
  readonly defaultDir: SortDirection;
  /** Final ORDER BY tiebreaker so pages never overlap. */
  readonly tiebreak: string;
  readonly map: (row: Row) => T;
};

/** Escapes % _ and the escape character itself for LIKE ... ESCAPE '\'. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function normalizeSearch(q: string | undefined): string {
  return (q ?? "").trim().slice(0, MAX_SEARCH_LENGTH);
}

/** Whole number in [min, max]; anything else falls back. */
export function clampInt(
  value: number | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  if (value === undefined || !Number.isInteger(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function resolveSort<Row, T>(spec: PageSpec<Row, T>, req: PageRequest) {
  const sort =
    req.sort !== undefined && Object.hasOwn(spec.sortColumns, req.sort)
      ? req.sort
      : spec.defaultSort;
  const dir: SortDirection =
    req.dir === "asc" || req.dir === "desc" ? req.dir : spec.defaultDir;
  return { sort, dir };
}

/**
 * Runs one search + sort + LIMIT/OFFSET query. Only the search pattern and
 * the numeric window come from the caller, and both are bound parameters;
 * column names come from the whitelist in `spec.sortColumns`.
 */
export function queryPage<Row, T>(
  db: Database,
  spec: PageSpec<Row, T>,
  req: PageRequest,
): Page<T> {
  const q = normalizeSearch(req.q);
  const size = clampInt(req.size, 1, MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE);
  const { sort, dir } = resolveSort(spec, req);
  const where = q ? `WHERE ${spec.searchWhere}` : "";
  const pattern = `%${escapeLike(q)}%`;
  const params = q ? Array<string>(spec.searchParams).fill(pattern) : [];

  const counted = db
    .prepare(`SELECT COUNT(*) AS n ${spec.from} ${where}`)
    .get(...params) as { n: number };
  const total = Number(counted.n);
  const pageCount = Math.max(1, Math.ceil(total / size));
  const page = clampInt(req.page, 1, pageCount, 1);
  const offset = (page - 1) * size;

  const column = spec.sortColumns[sort]!;
  const rows = db
    .prepare(
      `SELECT ${spec.select} ${spec.from} ${where}
       ORDER BY ${column} ${dir.toUpperCase()}, ${spec.tiebreak}
       LIMIT ? OFFSET ?`,
    )
    .all(...params, size, offset) as Row[];
  return {
    items: rows.map(spec.map),
    total,
    page,
    size,
    pageCount,
    q,
    sort,
    dir,
  };
}
