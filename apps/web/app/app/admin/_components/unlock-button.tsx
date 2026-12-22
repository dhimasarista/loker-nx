"use client";

import { LockOpen } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { runUnlock, type UnlockOutcome } from "./unlock-command";

type Phase =
  | { readonly kind: "idle" }
  | { readonly kind: "working" }
  | { readonly kind: "settled"; readonly outcome: UnlockOutcome };

type UnlockButtonProps = {
  lockerId: string;
  size?: "default" | "sm" | "lg";
  label?: string;
};

/** Admin opens a locker from the Kelola table (requestAdminUnlock). */
export function UnlockButton({
  lockerId,
  size = "default",
  label = "Buka pintu",
}: UnlockButtonProps) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });

  const unlock = async () => {
    setPhase({ kind: "working" });
    const outcome = await runUnlock(lockerId);
    setPhase({ kind: "settled", outcome });
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        size={size}
        onClick={unlock}
        disabled={phase.kind === "working"}
      >
        <LockOpen className="h-4 w-4" />
        {phase.kind === "working" ? "Membuka..." : label}
      </Button>
      {phase.kind === "settled" ? (
        <p
          role="status"
          className={cn(
            "text-sm",
            phase.outcome.ok ? "text-foreground" : "text-destructive",
          )}
        >
          {phase.outcome.message}
        </p>
      ) : null}
    </div>
  );
}
