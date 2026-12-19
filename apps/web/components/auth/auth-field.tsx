import type { LucideIcon } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type AuthFieldProps = React.ComponentProps<typeof Input> & {
  id: string;
  label: string;
  icon: LucideIcon;
};

/**
 * Dark input with a leading icon. The label is real but visually hidden; the
 * placeholder carries the same words for sighted users.
 */
export function AuthField({
  id,
  label,
  icon: Icon,
  className,
  ...props
}: AuthFieldProps) {
  return (
    <div>
      <Label htmlFor={id} className="sr-only">
        {label}
      </Label>
      <div className="relative">
        <Icon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-hero-muted"
        />
        <Input
          id={id}
          placeholder={label}
          className={cn(
            "border-hero-edge bg-hero pl-10 text-hero-foreground placeholder:text-hero-muted sm:h-11",
            "focus-visible:ring-hero-foreground focus-visible:ring-offset-hero-raised",
            "aria-invalid:border-alert-cell focus-visible:aria-invalid:ring-hero-foreground",
            className,
          )}
          {...props}
        />
      </div>
    </div>
  );
}

/** The solid blue action button of the auth card. */
export function AuthButton({
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      className={cn(
        "h-11 w-full bg-use-action text-use-action-foreground hover:bg-use-action/90 focus-visible:ring-hero-foreground focus-visible:ring-offset-hero-raised",
        className,
      )}
      {...props}
    />
  );
}
