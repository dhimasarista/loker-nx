"use client";

import { startTransition, useActionState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { IDLE_STATE, type ActionState } from "@/lib/action-state";
import { STRONG_FOCUS } from "@/lib/focus-ring";
import { cn } from "@/lib/utils";
import { ActionMessage } from "./action-message";

type ServerAction = (
  prev: ActionState,
  formData: FormData,
) => Promise<ActionState>;

type ActionButtonProps = {
  action: ServerAction;
  label: string;
  fields?: Readonly<Record<string, string>>;
  variant?: "default" | "outline" | "destructive" | "secondary" | "ghost";
  size?: "default" | "sm" | "xs";
  confirm?: {
    title: string;
    description: string;
    confirmLabel: string;
    /** Default "destructive"; use "default" for a confirm that is not a loss. */
    tone?: "default" | "destructive";
  };
  /** Full width and 44 px tall, for the phone view. */
  fullWidth?: boolean;
};

/** One Server Action behind a button, optionally behind a confirm dialog. */
export function ActionButton({
  action,
  label,
  fields = {},
  variant = "outline",
  size = "sm",
  confirm,
  fullWidth = false,
}: ActionButtonProps) {
  const [state, dispatch, pending] = useActionState(action, IDLE_STATE);

  const run = () => {
    const formData = new FormData();
    Object.entries(fields).forEach(([key, value]) => formData.set(key, value));
    startTransition(() => dispatch(formData));
  };

  const trigger = (
    <Button
      type="button"
      variant={variant}
      size={size}
      disabled={pending}
      onClick={confirm ? undefined : run}
      className={cn(fullWidth && "h-11 w-full", fullWidth && STRONG_FOCUS)}
    >
      {pending ? "Memproses..." : label}
    </Button>
  );

  return (
    <div
      className={cn(
        "flex flex-col gap-1",
        fullWidth ? "items-stretch" : "items-start",
      )}
    >
      {confirm ? (
        <AlertDialog>
          <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{confirm.title}</AlertDialogTitle>
              <AlertDialogDescription>
                {confirm.description}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Batal</AlertDialogCancel>
              <AlertDialogAction
                variant={confirm.tone ?? "destructive"}
                onClick={run}
              >
                {confirm.confirmLabel}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : (
        trigger
      )}
      <ActionMessage state={state} />
    </div>
  );
}
