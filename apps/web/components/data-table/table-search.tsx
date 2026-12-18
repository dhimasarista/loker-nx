"use client";

import { SearchIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const DEBOUNCE_MS = 300;

type TableSearchProps = {
  /** The q the server last applied. */
  applied: string;
  label: string;
  placeholder: string;
  onSearch: (q: string) => void;
};

/**
 * Debounced search box. The typed text lives here, not in the URL, so a live
 * refresh or a slow response never overwrites what is being typed; the URL
 * only follows once typing pauses.
 */
export function TableSearch({
  applied,
  label,
  placeholder,
  onSearch,
}: TableSearchProps) {
  const [value, setValue] = useState(applied);
  const [seenApplied, setSeenApplied] = useState(applied);
  const [pushed, setPushed] = useState(applied);

  // Back/forward or a cleared filter changes the URL from outside.
  if (applied !== seenApplied) {
    setSeenApplied(applied);
    if (applied !== pushed) {
      setValue(applied);
      setPushed(applied);
    }
  }

  useEffect(() => {
    const trimmed = value.trim();
    if (trimmed === pushed) return;
    const timer = setTimeout(() => {
      setPushed(trimmed);
      onSearch(trimmed);
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value, pushed, onSearch]);

  const clear = () => {
    setValue("");
    setPushed("");
    onSearch("");
  };

  return (
    <div role="search" className="relative w-full sm:max-w-xs">
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        name="q"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        maxLength={100}
        className="h-11 pr-11 pl-9 sm:h-9 sm:pr-9 [&::-webkit-search-cancel-button]:hidden"
      />
      {value !== "" ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Hapus pencarian"
          onClick={clear}
          className="absolute top-1/2 right-0 size-11 -translate-y-1/2 sm:size-9"
        >
          <XIcon aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}
