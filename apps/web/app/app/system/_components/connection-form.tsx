"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { IDLE_STATE } from "@/lib/action-state";
import { savePlcSettingsAction } from "@/lib/actions/plc-settings-actions";
import { ActionMessage } from "@/app/app/dashboard/_components/action-message";

export type ConnectionValues = Readonly<Record<string, string>>;

const SELECT =
  "h-11 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:h-10 md:text-sm";

function Field({
  name,
  label,
  hint,
  children,
}: {
  name: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid content-start gap-2">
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
  hint,
  type = "text",
  placeholder,
}: {
  name: string;
  label: string;
  values: ConnectionValues;
  hint?: string;
  type?: "text" | "number";
  placeholder?: string;
}) {
  return (
    <Field name={name} label={label} hint={hint}>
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

function Choice({
  name,
  label,
  values,
  options,
  hint,
}: {
  name: string;
  label: string;
  values: ConnectionValues;
  options: readonly (readonly [string, string])[];
  hint?: string;
}) {
  return (
    <Field name={name} label={label} hint={hint}>
      <select
        id={`plc-${name}`}
        name={name}
        defaultValue={values[name]}
        className={SELECT}
      >
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** Saved in the database; saving restarts the PLC connection in place. */
export function ConnectionForm({ values }: { values: ConnectionValues }) {
  const [state, formAction, pending] = useActionState(
    savePlcSettingsAction,
    IDLE_STATE,
  );
  return (
    <form action={formAction} className="border-t">
      <div className="grid gap-4 px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4">
        <Choice
          name="DRIVER"
          label="Mode koneksi"
          values={values}
          options={[
            ["simulated", "Simulator (tanpa PLC)"],
            ["modbus-server", "Modbus server (PLC sebagai client)"],
            ["modbus", "Modbus client (PLC sebagai server)"],
          ]}
        />
        <Text
          name="MODBUS_UNIT_ID"
          label="Unit ID"
          type="number"
          values={values}
        />
        <Text
          name="POLL_MS"
          label="Interval baca (ms)"
          type="number"
          values={values}
        />
      </div>
      <fieldset className="grid gap-4 border-t px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4">
        <legend className="sr-only">Modbus server</legend>
        <Text
          name="MODBUS_SERVER_HOST"
          label="Alamat dengar"
          values={values}
          hint="0.0.0.0 menerima dari semua kartu jaringan."
        />
        <Text
          name="MODBUS_SERVER_PORT"
          label="Port dengar"
          type="number"
          values={values}
        />
      </fieldset>
      <fieldset className="grid gap-4 border-t px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4">
        <legend className="sr-only">Modbus client</legend>
        <Choice
          name="MODBUS_TRANSPORT"
          label="Jalur"
          values={values}
          options={[
            ["tcp", "TCP"],
            ["rtu", "Serial (RTU)"],
          ]}
        />
        <Text
          name="MODBUS_HOST"
          label="Alamat PLC"
          values={values}
          placeholder="192.168.1.10"
        />
        <Text
          name="MODBUS_PORT"
          label="Port PLC"
          type="number"
          values={values}
        />
        <Text
          name="MODBUS_SERIAL_PATH"
          label="Port serial"
          values={values}
          placeholder="COM3"
        />
        <Text name="MODBUS_BAUD" label="Baud" type="number" values={values} />
      </fieldset>
      <div className="flex flex-wrap items-center gap-3 border-t bg-inset px-4 py-3 sm:px-5">
        <Button type="submit" disabled={pending}>
          {pending ? "Menyimpan..." : "Simpan dan mulai ulang"}
        </Button>
        <ActionMessage state={state} />
        <p className="text-xs text-muted-foreground">
          Koneksi PLC putus sebentar saat dimulai ulang.
        </p>
      </div>
    </form>
  );
}
