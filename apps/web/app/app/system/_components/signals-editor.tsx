"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Row = {
  key: string;
  label: string;
  address: string;
  scope: string;
  kind: string;
  activeHigh: boolean;
};

const MAX_ROWS = 16;
const EMPTY_ROW: Row = {
  key: "",
  label: "",
  address: "",
  scope: "global",
  kind: "info",
  activeHigh: true,
};

const SELECT =
  "h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const KIND_HINT: Readonly<Record<string, string>> = {
  info: "Only shown.",
  fault: "Shown as an alert and logged as an event on every change.",
  heartbeat:
    "The PLC toggles it. No change for the heartbeat timeout = the PLC is shown offline.",
  done: "Command acknowledge of a locker (per locker scope). An unlock waits for it.",
};

function parseRows(text: string): Row[] {
  try {
    const data: unknown = JSON.parse(text || "[]");
    if (!Array.isArray(data)) return [];
    return data.map((item: Partial<Row>) => ({
      key: String(item.key ?? ""),
      label: String(item.label ?? ""),
      address: String(item.address ?? ""),
      scope: String(item.scope ?? "global"),
      kind: String(item.kind ?? "info"),
      activeHigh: item.activeHigh !== false,
    }));
  } catch {
    return [];
  }
}

/** Blank rows are dropped; the rest is what the server validates. */
function serialize(rows: readonly Row[]): string {
  const filled = rows.filter(
    (r) => r.key.trim() || r.label.trim() || r.address.trim(),
  );
  return filled.length === 0 ? "" : JSON.stringify(filled);
}

/**
 * Edits the optional extra feedback signals. It submits as the hidden field
 * S7_EXTRA_SIGNALS inside the connection form, so one save stores everything.
 */
export function SignalsEditor({
  initial,
  heartbeatS,
  doneMs,
  shown,
}: {
  initial: string;
  heartbeatS: string;
  doneMs: string;
  shown: boolean;
}) {
  const [rows, setRows] = useState<Row[]>(() => parseRows(initial));
  const change = (index: number, patch: Partial<Row>) =>
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );

  return (
    <div hidden={!shown} className="border-t px-4 py-4 sm:px-5">
      <input type="hidden" name="S7_EXTRA_SIGNALS" value={serialize(rows)} />
      <h3 className="font-display text-base font-semibold">
        Extra feedback signals
      </h3>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        Optional, off while the list is empty. Read-only Merker bits the PLC
        programmer adds later (for example M22.0). A per locker signal covers 6
        consecutive bits, locker 1 to 6. Do not use the command bytes or the
        door and occupied bits.
      </p>
      <div className="mt-3 space-y-3">
        {rows.map((row, index) => (
          <div
            key={index}
            className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2 lg:grid-cols-6"
          >
            <div className="grid gap-1.5">
              <Label htmlFor={`sig-key-${index}`}>Key</Label>
              <Input
                id={`sig-key-${index}`}
                value={row.key}
                placeholder="pump-fault"
                onChange={(e) => change(index, { key: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`sig-label-${index}`}>Label</Label>
              <Input
                id={`sig-label-${index}`}
                value={row.label}
                placeholder="Pump fault"
                onChange={(e) => change(index, { label: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`sig-address-${index}`}>Address</Label>
              <Input
                id={`sig-address-${index}`}
                value={row.address}
                placeholder="M22.0"
                onChange={(e) => change(index, { address: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`sig-scope-${index}`}>Scope</Label>
              <select
                id={`sig-scope-${index}`}
                className={SELECT}
                value={row.scope}
                onChange={(e) => change(index, { scope: e.target.value })}
              >
                <option value="global">Global (1 bit)</option>
                <option value="locker">Per locker (6 bits)</option>
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`sig-kind-${index}`}>Kind</Label>
              <select
                id={`sig-kind-${index}`}
                className={SELECT}
                value={row.kind}
                onChange={(e) => change(index, { kind: e.target.value })}
              >
                <option value="info">Info</option>
                <option value="fault">Fault</option>
                <option value="heartbeat">Heartbeat</option>
                <option value="done">Done (ack)</option>
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`sig-polarity-${index}`}>Polarity</Label>
              <select
                id={`sig-polarity-${index}`}
                className={SELECT}
                value={row.activeHigh ? "high" : "low"}
                onChange={(e) =>
                  change(index, { activeHigh: e.target.value === "high" })
                }
              >
                <option value="high">1 = active</option>
                <option value="low">0 = active</option>
              </select>
            </div>
            <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-5">
              {KIND_HINT[row.kind] ?? ""}
            </p>
            <div className="flex items-end justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setRows((current) => current.filter((_, i) => i !== index))
                }
              >
                Remove
              </Button>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={rows.length >= MAX_ROWS}
          onClick={() => setRows((current) => [...current, { ...EMPTY_ROW }])}
        >
          Add signal
        </Button>
        <span className="text-xs text-muted-foreground">
          {rows.length} of {MAX_ROWS}
        </span>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="grid content-start gap-2">
          <Label htmlFor="plc-S7_HEARTBEAT_TIMEOUT_S">
            Heartbeat timeout (s)
          </Label>
          <Input
            id="plc-S7_HEARTBEAT_TIMEOUT_S"
            name="S7_HEARTBEAT_TIMEOUT_S"
            type="number"
            inputMode="numeric"
            defaultValue={heartbeatS}
          />
          <p className="text-xs leading-relaxed text-muted-foreground">
            2 to 60. Default 5.
          </p>
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor="plc-S7_DONE_TIMEOUT_MS">Done timeout (ms)</Label>
          <Input
            id="plc-S7_DONE_TIMEOUT_MS"
            name="S7_DONE_TIMEOUT_MS"
            type="number"
            inputMode="numeric"
            defaultValue={doneMs}
          />
          <p className="text-xs leading-relaxed text-muted-foreground">
            How long an unlock waits for a done signal. 200 to 30000. Default
            3000.
          </p>
        </div>
      </div>
    </div>
  );
}
