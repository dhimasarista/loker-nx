import type { ResetFormState } from "@/lib/actions/auth-actions";
import { cn } from "@/lib/utils";

export function ResetMessage({ state }: { state: ResetFormState }) {
  if (!state.message) return null;
  return (
    <p
      role={state.ok ? "status" : "alert"}
      className={cn(
        "text-sm",
        state.ok ? "text-hero-muted" : "font-medium text-alert-cell",
      )}
    >
      {state.message}
    </p>
  );
}
