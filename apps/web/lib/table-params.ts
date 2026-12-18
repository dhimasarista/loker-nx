/**
 * URL state of a data table: ?q=&page=&size=&sort=&dir=. Pure helpers, shared
 * by the server page (parse) and the client table (build links), so this file
 * must not import @loker/core, which pulls in node:sqlite.
 */

/** Page sizes offered in the UI. The core enforces its own cap (50) too. */
export const PAGE_SIZES = [10, 25, 50] as const;
export const DEFAULT_PAGE_SIZE = 10;

export type SearchParamsInput = Record<string, string | string[] | undefined>;

export type TableRequest = {
  readonly q: string;
  readonly page: number;
  readonly size: number;
  readonly sort?: string;
  readonly dir?: string;
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Anything unusable becomes NaN, which the core query treats as "default". */
function toNumber(value: string | undefined): number {
  return value === undefined || value.trim() === ""
    ? Number.NaN
    : Number(value);
}

export function parseTableParams(params: SearchParamsInput): TableRequest {
  return {
    q: first(params.q) ?? "",
    page: toNumber(first(params.page)),
    size: toNumber(first(params.size)),
    sort: first(params.sort),
    dir: first(params.dir),
  };
}

export type TablePatch = Readonly<Record<string, string | number | undefined>>;

const KEYS_TO_DROP_WHEN_DEFAULT: Readonly<Record<string, string>> = {
  page: "1",
  size: String(DEFAULT_PAGE_SIZE),
};

/**
 * The URL after applying `patch` to the current query string. Empty values
 * and defaults are removed so links stay short. Changing the search, size or
 * sort sends the table back to page 1 unless the patch sets a page itself.
 */
export function buildTableHref(
  pathname: string,
  current: URLSearchParams,
  patch: TablePatch,
): string {
  const next = new URLSearchParams(current);
  const resetsPage = !("page" in patch) && Object.keys(patch).length > 0;
  if (resetsPage) next.delete("page");
  for (const [key, value] of Object.entries(patch)) {
    const text = value === undefined ? "" : String(value);
    if (text === "" || KEYS_TO_DROP_WHEN_DEFAULT[key] === text) {
      next.delete(key);
    } else {
      next.set(key, text);
    }
  }
  const query = next.toString();
  return query ? `${pathname}?${query}` : pathname;
}
