/**
 * The shadcn default focus ring (ring/50, about 1.5:1 on white) is too faint
 * to find from the keyboard. Screens built for the monitor and the phone view
 * add this solid ring instead, 3:1 or better in both themes.
 */
export const STRONG_FOCUS =
  "focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background";
