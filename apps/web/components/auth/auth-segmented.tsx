import { cn } from "@/lib/utils";

export type SegmentOption<T extends string> = {
  readonly value: T;
  readonly label: string;
};

type AuthSegmentedProps<T extends string> = {
  name: string;
  legend: string;
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
};

/**
 * Two or three choices in one row, built on native radio buttons so the
 * arrow keys, the form and screen readers work without extra code. The
 * legend is read aloud but not drawn.
 */
export function AuthSegmented<T extends string>({
  name,
  legend,
  value,
  options,
  onChange,
}: AuthSegmentedProps<T>) {
  return (
    <fieldset className="grid auto-cols-fr grid-flow-col gap-1 rounded-lg border border-hero-edge bg-hero p-1">
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className={cn(
            "flex min-h-11 cursor-pointer items-center justify-center rounded-md px-3 text-sm font-medium text-hero-muted transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-hero-foreground",
            value === option.value
              ? "bg-use-action text-use-action-foreground"
              : "hover:text-hero-foreground",
          )}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
