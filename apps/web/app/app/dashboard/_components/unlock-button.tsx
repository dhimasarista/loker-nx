"use client";

import { LockOpen } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { STRONG_FOCUS } from "@/lib/focus-ring";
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
  /** Full width and 44 px tall, for the phone view. */
  fullWidth?: boolean;
  /** Presence not proven yet: the banner above says what is missing. */
  disabled?: boolean;
};

export function UnlockButton({
  lockerId,
  size = "default",
  label = "Buka",
  fullWidth = false,
  disabled = false,
}: UnlockButtonProps) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });

  const unlock = async () => {
    setPhase({ kind: "working" });
    const outcome = await runUnlock(lockerId);
    setPhase({ kind: "settled", outcome });
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-1",
        fullWidth ? "items-stretch" : "items-start",
      )}
    >
      <Button
        type="button"
        size={size}
        onClick={unlock}
        disabled={disabled || phase.kind === "working"}
        className={cn(fullWidth && "h-11 w-full", fullWidth && STRONG_FOCUS)}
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
