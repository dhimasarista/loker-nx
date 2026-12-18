"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PAGE_SIZES } from "@/lib/table-params";

type TablePagerProps = {
  page: number;
  pageCount: number;
  size: number;
  /** Id prefix so two tables on one screen never share label ids. */
  idPrefix: string;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
};

export function TablePager({
  page,
  pageCount,
  size,
  idPrefix,
  onPage,
  onSize,
}: TablePagerProps) {
  const sizeId = `${idPrefix}-size`;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t px-3 py-3 sm:px-4">
      <div className="flex items-center gap-2 text-sm">
        <label htmlFor={sizeId} className="text-muted-foreground">
          Baris per halaman
        </label>
        <Select value={String(size)} onValueChange={(v) => onSize(Number(v))}>
          <SelectTrigger
            id={sizeId}
            className="w-20 data-[size=default]:h-11 sm:data-[size=default]:h-9"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PAGE_SIZES.map((option) => (
              <SelectItem key={option} value={String(option)}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <nav
        aria-label="Halaman tabel"
        className="flex items-center gap-2 max-sm:w-full max-sm:flex-wrap max-sm:justify-between"
      >
        <Button
          type="button"
          variant="outline"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          className="h-11 sm:h-9"
        >
          <ChevronLeftIcon aria-hidden="true" />
          Sebelumnya
        </Button>
        <span
          aria-live="polite"
          className="text-sm whitespace-nowrap tabular-nums max-sm:order-first max-sm:w-full max-sm:text-center"
        >
          Halaman {page} dari {pageCount}
        </span>
        <Button
          type="button"
          variant="outline"
          onClick={() => onPage(page + 1)}
          disabled={page >= pageCount}
          className="h-11 sm:h-9"
        >
          Berikutnya
          <ChevronRightIcon aria-hidden="true" />
        </Button>
      </nav>
    </div>
  );
}
