import { cn } from "@/lib/utils";

/**
 * The brand is a wordmark only (the owner's choice): "LOKER" set in
 * Bricolage Grotesque ExtraBold with tight tracking, as live text in
 * currentColor so it follows the theme and the surface it sits on.
 * `mark` is the single "L" for places too narrow for the word (the rail).
 */
export function Logo({
  variant = "word",
  className,
}: {
  variant?: "word" | "mark";
  className?: string;
}) {
  return (
    <span
      role="img"
      aria-label="Loker"
      className={cn(
        "inline-block font-display leading-none font-extrabold tracking-tighter select-none",
        className,
      )}
    >
      <span aria-hidden>{variant === "mark" ? "L" : "LOKER"}</span>
    </span>
  );
}
