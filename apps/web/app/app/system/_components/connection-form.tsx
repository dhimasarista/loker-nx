"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { IDLE_STATE } from "@/lib/action-state";
import { savePlcSettingsAction } from "@/lib/actions/plc-settings-actions";
import { ActionMessage } from "@/app/app/dashboard/_components/action-message";
import {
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
  shown,
  className,
  children,
}: {
  name: string;
  label: string;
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
    </div>
  );
}

function Text({
  name,
  label,
  values,
  shown,
  type = "text",
  placeholder,
}: {
  name: string;
  label: string;
  values: ConnectionValues;
  shown: ReadonlySet<string>;
  type?: "text" | "number";
  placeholder?: string;
}) {
  return (
    <Field name={name} label={label} shown={shown.has(name)}>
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
          label="Mode koneksi"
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
            <option value="simulated">Simulator (tanpa PLC)</option>
            <option value="s7">Siemens S7</option>
          </select>
        </Field>
        <Text
          name="S7_HOST"
          label="Alamat PLC"
          values={values}
          shown={shown}
          placeholder="192.168.20.20"
        />
        <Text
          name="S7_PORT"
          label="Port PLC"
          type="number"
          values={values}
          shown={shown}
        />
        <Text
          name="S7_RACK"
          label="Rack"
          type="number"
          values={values}
          shown={shown}
        />
        <Text
          name="S7_SLOT"
          label="Slot"
          type="number"
          values={values}
          shown={shown}
        />
        <Text
          name="S7_STORE_BYTE"
          label="Byte perintah simpan (MB)"
          type="number"
          values={values}
          shown={shown}
        />
        <Text
          name="S7_TAKE_BYTE"
          label="Byte perintah ambil (MB)"
          type="number"
          values={values}
          shown={shown}
        />
        <Text
          name="S7_DOOR_BYTE"
          label="Byte status pintu (MB)"
          type="number"
          values={values}
          shown={shown}
        />
        <Text
          name="S7_OCCUPIED_BYTE"
          label="Byte loker terisi (MB)"
          type="number"
          values={values}
          shown={shown}
        />
        <Text
          name="S7_PULSE_MS"
          label="Lama pulsa perintah (ms)"
          type="number"
          values={values}
          shown={shown}
        />
        <Text
          name="S7_DOOR_DEBOUNCE_MS"
          label="Penahan gangguan pintu (ms)"
          type="number"
          values={values}
          shown={shown}
        />
        <Text
          name="S7_TIMEOUT_MS"
          label="Batas waktu (ms)"
          type="number"
          values={values}
          shown={shown}
        />
        <Text
          name="POLL_MS"
          label="Jeda baca (ms)"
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
          {pending ? "Menyimpan..." : "Simpan dan mulai ulang"}
        </Button>
        <ActionMessage state={state} />
      </div>
    </form>
  );
}
