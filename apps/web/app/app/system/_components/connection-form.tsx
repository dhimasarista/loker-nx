"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { IDLE_STATE } from "@/lib/action-state";
import { savePlcSettingsAction } from "@/lib/actions/plc-settings-actions";
import { ActionMessage } from "@/app/app/dashboard/_components/action-message";
import {
  DRIVER_HINTS,
  isDriver,
  visibleConnectionFields,
  type Driver,
} from "./connection-fields";
import { SignalsEditor } from "./signals-editor";

export type ConnectionValues = Readonly<Record<string, string>>;

const SELECT =
  "h-11 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:h-10 md:text-sm";

/**
 * A field the current mode does not use is hidden, not removed: it still
 * submits, so values saved for another mode survive flipping between modes.
 */
function Field({
  name,
  label,
  hint,
  shown,
  className,
  children,
}: {
  name: string;
  label: string;
  hint?: string;
  shown: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      hidden={!shown}
      className={`grid content-start gap-2 ${className ?? ""}`}
    >
      <Label htmlFor={`plc-${name}`}>{label}</Label>
      {children}
      {hint ? (
        <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

function Text({
  name,
  label,
  values,
  shown,
  hint,
  type = "text",
  placeholder,
}: {
  name: string;
  label: string;
  values: ConnectionValues;
  shown: ReadonlySet<string>;
  hint?: string;
  type?: "text" | "number";
  placeholder?: string;
}) {
  return (
    <Field name={name} label={label} hint={hint} shown={shown.has(name)}>
      <Input
        id={`plc-${name}`}
        name={name}
        type={type}
        defaultValue={values[name] ?? ""}
        placeholder={placeholder}
        inputMode={type === "number" ? "numeric" : undefined}
      />
    </Field>
  );
}

/** Saved in the database; saving restarts the PLC connection in place. */
export function ConnectionForm({ values }: { values: ConnectionValues }) {
  const [state, formAction, pending] = useActionState(
    savePlcSettingsAction,
    IDLE_STATE,
  );
  const [driver, setDriver] = useState<Driver>(
    isDriver(values.DRIVER ?? "") ? (values.DRIVER as Driver) : "simulated",
  );
  const shown = visibleConnectionFields(driver);

  return (
    <form action={formAction} className="border-t">
      <div className="grid gap-4 px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4">
        <Field
          name="DRIVER"
          label="Connection mode"
          hint={DRIVER_HINTS[driver]}
          shown
          className="sm:col-span-2"
        >
          <select
            id="plc-DRIVER"
            name="DRIVER"
            value={driver}
            onChange={(e) => {
              if (isDriver(e.target.value)) setDriver(e.target.value);
            }}
            className={SELECT}
          >
            <option value="simulated">Simulator (no PLC)</option>
            <option value="s7">Siemens S7 (we connect to the PLC)</option>
          </select>
        </Field>
        <Text
          name="S7_HOST"
          label="PLC address"
          values={values}
          shown={shown}
          placeholder="192.168.20.20"
          hint="IP address of the S7-1200 or S7-1500 CPU."
        />
        <Text
          name="S7_PORT"
          label="PLC port"
          type="number"
          values={values}
          shown={shown}
          hint="102 for S7 (ISO-on-TCP)."
        />
        <Text
          name="S7_RACK"
          label="Rack"
          type="number"
          values={values}
          shown={shown}
          hint="0 for S7-1200 and S7-1500."
        />
        <Text
          name="S7_SLOT"
          label="Slot"
          type="number"
          values={values}
          shown={shown}
          hint="1 for S7-1200 and S7-1500."
        />
        <Text
          name="S7_STORE_BYTE"
          label="Store command byte (MB)"
          type="number"
          values={values}
          shown={shown}
          hint="Merker byte this system pulses to store. 10 = MB10, bit n is locker n+1."
        />
        <Text
          name="S7_TAKE_BYTE"
          label="Take command byte (MB)"
          type="number"
          values={values}
          shown={shown}
          hint="Merker byte this system pulses to take out. 11 = MB11."
        />
        <Text
          name="S7_DOOR_BYTE"
          label="Door feedback byte (MB)"
          type="number"
          values={values}
          shown={shown}
          hint="Merker byte the PLC sets while a door is open. 20 = MB20."
        />
        <Text
          name="S7_OCCUPIED_BYTE"
          label="Occupied byte (MB)"
          type="number"
          values={values}
          shown={shown}
          hint="Merker byte the PLC sets while a locker is occupied. 21 = MB21."
        />
        <Text
          name="S7_PULSE_MS"
          label="Command pulse (ms)"
          type="number"
          values={values}
          shown={shown}
          hint="How long a command bit stays 1 before it is set back to 0 (50 to 10000)."
        />
        <Text
          name="S7_DOOR_DEBOUNCE_MS"
          label="Door debounce (ms)"
          type="number"
          values={values}
          shown={shown}
          hint="A door change counts only after it was read the same this long, so a switch bounce is ignored. 0 = off (0 to 5000)."
        />
        <Text
          name="S7_TIMEOUT_MS"
          label="Timeout (ms)"
          type="number"
          values={values}
          shown={shown}
          hint="Per connect, read or write."
        />
        <Text
          name="POLL_MS"
          label="Poll interval (ms)"
          type="number"
          values={values}
          shown={shown}
        />
      </div>
      <SignalsEditor
        initial={values.S7_EXTRA_SIGNALS ?? ""}
        heartbeatS={values.S7_HEARTBEAT_TIMEOUT_S ?? "5"}
        doneMs={values.S7_DONE_TIMEOUT_MS ?? "3000"}
        shown={driver === "s7"}
      />
      <div className="flex flex-wrap items-center gap-3 border-t bg-inset px-4 py-3 sm:px-5">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save and restart"}
        </Button>
        <ActionMessage state={state} />
        <p className="text-xs text-muted-foreground">
          The PLC link drops briefly while it restarts.
        </p>
      </div>
    </form>
  );
}
