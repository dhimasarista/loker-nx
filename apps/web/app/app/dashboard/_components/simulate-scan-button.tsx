"use client";

import { QrCode } from "lucide-react";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { IDLE_STATE } from "@/lib/action-state";
import { simulateKioskScanAction } from "@/lib/actions/presence-actions";
import { ActionMessage } from "./action-message";

/** Preview only (DEMO_KIOSK=true): no kiosk screen exists to scan. */
export function SimulateScanButton() {
  const [state, action, pending] = useActionState(
    simulateKioskScanAction,
    IDLE_STATE,
  );
  return (
    <form action={action} className="mt-2 flex flex-wrap items-center gap-3">
      <Button type="submit" size="sm" disabled={pending}>
        <QrCode />
        {pending ? "Memproses..." : "Simulasikan pindai QR kiosk"}
      </Button>
      <span className="text-xs text-muted-foreground">
        Mode pratinjau: tidak ada kiosk, jadi tombol ini menggantikan
        pemindaian.
      </span>
      <ActionMessage state={state} />
    </form>
  );
}
