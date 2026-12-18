"use client";

import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon } from "lucide-react";
import { useId, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { TablePager } from "./table-pager";
import { TableSearch } from "./table-search";
import { useTableNav } from "./use-table-nav";

export type DataTableColumn<T> = {
  id: string;
  header: string;
  /** Server sort key from the core whitelist; omit for a plain column. */
  sortKey?: string;
  cell: (row: T) => ReactNode;
  /** Classes for the cell, e.g. "font-medium". */
  className?: string;
};

/** What the server answered, straight from the core Page. */
export type DataTablePage = {
  total: number;
  page: number;
  size: number;
  pageCount: number;
  q: string;
  sort: string;
  dir: "asc" | "desc";
};

type DataTableProps<T> = {
  /** Accessible name of the table, e.g. "Daftar pengguna". */
  label: string;
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  getRowKey: (row: T) => string | number;
  page: DataTablePage;
  searchLabel: string;
  searchPlaceholder: string;
  /** Shown when the table is empty and nothing is being searched. */
  emptyMessage: string;
};

function SortHeader<T>({
  column,
  page,
  onSort,
}: {
  column: DataTableColumn<T>;
  page: DataTablePage;
  onSort: (key: string, dir: "asc" | "desc") => void;
}) {
  const key = column.sortKey;
  if (!key) return column.header;
  const active = page.sort === key;
  const next = active && page.dir === "asc" ? "desc" : "asc";
  const Icon = !active
    ? ArrowUpDownIcon
    : page.dir === "asc"
      ? ArrowUpIcon
      : ArrowDownIcon;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => onSort(key, next)}
      aria-label={`Urutkan ${column.header.toLowerCase()}`}
      className={cn(
        "-ml-2 h-8 px-2 text-xs font-medium",
        active ? "text-foreground" : "text-muted-foreground",
      )}
    >
      {column.header}
      <Icon
        aria-hidden="true"
        className={cn(!active && "text-muted-foreground")}
      />
    </Button>
  );
}

function ariaSort(
  column: { sortKey?: string },
  page: DataTablePage,
): "ascending" | "descending" | "none" | undefined {
  if (!column.sortKey) return undefined;
  if (page.sort !== column.sortKey) return "none";
  return page.dir === "asc" ? "ascending" : "descending";
}

function EmptyState({
  q,
  emptyMessage,
  onClear,
}: {
  q: string;
  emptyMessage: string;
  onClear: () => void;
}) {
  const searching = q !== "";
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
      <p className="text-sm text-muted-foreground">
        {searching ? `Tidak ada hasil untuk "${q}".` : emptyMessage}
      </p>
      {searching ? (
        <Button
          type="button"
          variant="outline"
          onClick={onClear}
          className="h-11 sm:h-9"
        >
          Hapus pencarian
        </Button>
      ) : null}
    </div>
  );
}

/**
 * A table whose search, sort and pages live on the server. It only renders
 * the rows it is given and writes the person's choices into the URL.
 * Below the sm breakpoint every row becomes a stacked block, so the page
 * itself never scrolls sideways.
 */
export function DataTable<T>({
  label,
  columns,
  rows,
  getRowKey,
  page,
  searchLabel,
  searchPlaceholder,
  emptyMessage,
}: DataTableProps<T>) {
  const idPrefix = useId();
  const { go, pending } = useTableNav();

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-3 py-3 sm:px-4">
        <TableSearch
          applied={page.q}
          label={searchLabel}
          placeholder={searchPlaceholder}
          onSearch={(q) => go({ q })}
        />
        <p
          aria-live="polite"
          className="text-sm text-muted-foreground tabular-nums"
        >
          {page.total} data
        </p>
      </div>
      <div
        aria-busy={pending}
        className={cn("transition-opacity", pending && "opacity-60")}
      >
        {rows.length === 0 ? (
          <EmptyState
            q={page.q}
            emptyMessage={emptyMessage}
            onClear={() => go({ q: undefined })}
          />
        ) : (
          <Table aria-label={label} className="max-sm:block">
            <TableHeader className="max-sm:hidden">
              <TableRow>
                {columns.map((column) => (
                  <TableHead
                    key={column.id}
                    scope="col"
                    aria-sort={ariaSort(column, page)}
                    className="px-3"
                  >
                    <SortHeader
                      column={column}
                      page={page}
                      onSort={(sort, dir) => go({ sort, dir })}
                    />
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody className="max-sm:block">
              {rows.map((row) => (
                <TableRow
                  key={getRowKey(row)}
                  className="max-sm:block max-sm:px-1 max-sm:py-2.5"
                >
                  {columns.map((column) => (
                    <TableCell
                      key={column.id}
                      data-label={column.header}
                      className={cn(
                        "px-3",
                        "max-sm:flex max-sm:items-start max-sm:justify-between max-sm:gap-4 max-sm:py-1.5 max-sm:text-right max-sm:break-words max-sm:whitespace-normal",
                        "max-sm:before:shrink-0 max-sm:before:text-left max-sm:before:text-xs max-sm:before:text-muted-foreground max-sm:before:content-[attr(data-label)]",
                        "max-sm:[&_button]:min-h-11",
                        column.className,
                      )}
                    >
                      {column.cell(row)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      <TablePager
        idPrefix={idPrefix}
        page={page.page}
        pageCount={page.pageCount}
        size={page.size}
        onPage={(next) => go({ page: next })}
        onSize={(size) => go({ size })}
      />
    </div>
  );
}
