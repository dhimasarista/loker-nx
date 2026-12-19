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
  isTransport,
  visibleConnectionFields,
  type Driver,
  type Transport,
} from "./connection-fields";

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
  const [transport, setTransport] = useState<Transport>(
    isTransport(values.MODBUS_TRANSPORT ?? "")
      ? (values.MODBUS_TRANSPORT as Transport)
      : "tcp",
  );
  const shown = visibleConnectionFields(driver, transport);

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
            <option value="modbus-server">
              Modbus server (PLC connects as client)
            </option>
            <option value="modbus">
              Modbus client (we connect to the PLC)
            </option>
          </select>
        </Field>
        <Field
          name="MODBUS_TRANSPORT"
          label="Transport"
          hint={
            transport === "tcp"
              ? "Over the network. The serial port is not used."
              : "Over a serial cable (RS-485 or RS-232)."
          }
          shown={shown.has("MODBUS_TRANSPORT")}
        >
          <select
            id="plc-MODBUS_TRANSPORT"
            name="MODBUS_TRANSPORT"
            value={transport}
            onChange={(e) => {
              if (isTransport(e.target.value)) setTransport(e.target.value);
            }}
            className={SELECT}
          >
            <option value="tcp">TCP</option>
            <option value="rtu">Serial (RTU)</option>
          </select>
        </Field>
        <Text
          name="MODBUS_SERVER_HOST"
          label="Listen address"
          values={values}
          shown={shown}
          hint="0.0.0.0 accepts connections on every network interface."
        />
        <Text
          name="MODBUS_SERVER_PORT"
          label="Listen port"
          type="number"
          values={values}
          shown={shown}
        />
        <Text
          name="MODBUS_HOST"
          label="PLC address"
          values={values}
          shown={shown}
          placeholder="192.168.1.10"
        />
        <Text
          name="MODBUS_PORT"
          label="PLC port"
          type="number"
          values={values}
          shown={shown}
        />
        <Text
          name="MODBUS_SERIAL_PATH"
          label="Serial port"
          values={values}
          shown={shown}
          placeholder="COM3"
        />
        <Text
          name="MODBUS_BAUD"
          label="Baud"
          type="number"
          values={values}
          shown={shown}
        />
        <Text
          name="MODBUS_UNIT_ID"
          label="Unit ID"
          type="number"
          values={values}
          shown={shown}
        />
        <Text
          name="POLL_MS"
          label="Poll interval (ms)"
          type="number"
          values={values}
          shown={shown}
        />
      </div>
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
