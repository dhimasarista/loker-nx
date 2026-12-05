import type { ActionState } from "@/lib/action-state";
import { cn } from "@/lib/utils";

export function ActionMessage({
  state,
  className,
}: {
  state: ActionState;
  className?: string;
}) {
  if (state.status === "idle") return null;
  return (
    <p
      role="status"
      className={cn(
        "text-xs",
        state.status === "error" ? "text-destructive" : "text-muted-foreground",
        className,
      )}
    >
      {state.message}
    </p>
  );
}
