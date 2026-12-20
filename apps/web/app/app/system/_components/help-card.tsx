"use client";

import type { HelpSettings } from "@loker/core";
import { useActionState, useState } from "react";
import { PanelHeader } from "@/components/app/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { IDLE_STATE } from "@/lib/action-state";
import { saveHelpSettingsAction } from "@/lib/actions/help-settings-actions";
import { ActionMessage } from "@/app/app/dashboard/_components/action-message";

type FieldSpec = {
  readonly name: keyof HelpSettings;
  readonly label: string;
  readonly hint: string;
  readonly placeholder?: string;
  readonly inputMode?: "tel" | "email";
  readonly wide?: boolean;
};

const FIELDS: readonly FieldSpec[] = [
  {
    name: "title",
    label: "Title",
    hint: 'Heading of the help screen. Empty uses "Butuh bantuan?".',
    placeholder: "Butuh bantuan?",
  },
  {
    name: "contactName",
    label: "Contact name",
    hint: "Shown as Petugas, for example the building management desk.",
    placeholder: "Pengelola gedung",
  },
  {
    name: "phone",
    label: "Phone",
    hint: "Digits and an optional leading +. Shown large.",
    placeholder: "+62 778 123456",
    inputMode: "tel",
  },
  {
    name: "whatsapp",
    label: "WhatsApp",
    hint: "Digits and an optional leading +. Shown large.",
    placeholder: "+62 812 3456 7890",
    inputMode: "tel",
  },
  {
    name: "email",
    label: "Email",
    hint: "Optional contact address.",
    inputMode: "email",
  },
  {
    name: "hours",
    label: "Service hours",
    hint: "Shown as Jam layanan.",
    placeholder: "Senin-Jumat 08.00-17.00",
  },
];

function Field({
  spec,
  value,
  maxLength,
  onChange,
}: {
  spec: FieldSpec;
  value: string;
  maxLength: number;
  onChange: (value: string) => void;
}) {
  const id = `help-${spec.name}`;
  return (
    <div className="grid content-start gap-2">
      <Label htmlFor={id}>{spec.label}</Label>
      <Input
        id={id}
        name={spec.name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={spec.placeholder}
        inputMode={spec.inputMode}
        maxLength={maxLength}
        autoComplete="off"
      />
      <p className="text-xs leading-relaxed text-muted-foreground">
        {spec.hint}
      </p>
    </div>
  );
}

/**
 * Contact texts on the HMI's Bantuan overlay. Saved as typed and shown to
 * locker users, so they are written in plain Indonesian.
 */
export function HelpCard({
  settings,
  maxLength,
}: {
  settings: HelpSettings;
  maxLength: Readonly<Record<keyof HelpSettings, number>>;
}) {
  const [state, formAction, pending] = useActionState(
    saveHelpSettingsAction,
    IDLE_STATE,
  );
  // Controlled, so a refused save keeps what the admin typed.
  const [values, setValues] = useState<HelpSettings>(settings);
  const set = (name: keyof HelpSettings) => (value: string) =>
    setValues((prev) => ({ ...prev, [name]: value }));

  return (
    <section
      aria-labelledby="system-help"
      className="overflow-hidden rounded-xl border bg-card"
    >
      <PanelHeader
        titleId="system-help"
        title="HMI help"
        description="Contact details on the Bantuan screen of the HMI (/hmi). Every text here is shown to locker users exactly as typed, so write it in plain Indonesian. Empty fields are left out."
      />
      <form action={formAction}>
        <div className="grid gap-4 px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-3">
          {FIELDS.map((spec) => (
            <Field
              key={spec.name}
              spec={spec}
              value={values[spec.name]}
              maxLength={maxLength[spec.name]}
              onChange={set(spec.name)}
            />
          ))}
          <div className="grid content-start gap-2 sm:col-span-2 lg:col-span-3">
            <Label htmlFor="help-note">Note</Label>
            <Textarea
              id="help-note"
              name="note"
              rows={2}
              value={values.note}
              onChange={(e) => set("note")(e.target.value)}
              maxLength={maxLength.note}
              placeholder="Kartu barcode hilang? Datang ke meja resepsionis lantai 1."
            />
            <p className="text-xs leading-relaxed text-muted-foreground">
              A free line at the end. With every field empty the HMI shows
              &quot;Hubungi petugas di lokasi.&quot;
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t bg-inset px-4 py-3 sm:px-5">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving..." : "Save"}
          </Button>
          <ActionMessage state={state} />
        </div>
      </form>
    </section>
  );
}
