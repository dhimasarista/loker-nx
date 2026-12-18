"use client";

import { MAX_BOOKING_DAYS } from "@loker/contracts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const DAY_OPTIONS = Array.from({ length: MAX_BOOKING_DAYS }, (_, i) => i + 1);

type DaysSelectProps = {
  id: string;
  value: number;
  onChange: (days: number) => void;
};

export function DaysSelect({ id, value, onChange }: DaysSelectProps) {
  return (
    <Select
      value={String(value)}
      onValueChange={(next) => onChange(Number(next))}
    >
      <SelectTrigger id={id} className="w-32 data-[size=default]:h-11">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {DAY_OPTIONS.map((days) => (
          <SelectItem key={days} value={String(days)}>
            {days} hari
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
