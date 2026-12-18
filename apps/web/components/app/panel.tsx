import { cn } from "@/lib/utils";

/**
 * The standard content block: card surface, one stroke, header split from
 * the body by a stroke. Depth comes from the page/panel step, not a shadow.
 */
export function Panel({
  className,
  ...props
}: React.ComponentProps<"section">) {
  return (
    <section
      data-slot="panel"
      className={cn(
        "flex min-w-0 flex-col rounded-xl border bg-card text-card-foreground",
        className,
      )}
      {...props}
    />
  );
}

type PanelHeaderProps = {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** id for the title, so the section can be aria-labelledby it. */
  titleId?: string;
  level?: 2 | 3;
  className?: string;
};

export function PanelHeader({
  title,
  description,
  actions,
  titleId,
  level = 2,
  className,
}: PanelHeaderProps) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <header
      className={cn(
        "flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b px-4 py-3.5 sm:px-5",
        className,
      )}
    >
      <div className="min-w-0">
        <Heading
          id={titleId}
          className="font-display text-lg leading-tight font-semibold"
        >
          {title}
        </Heading>
        {description ? (
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}

export function PanelBody({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return <div className={cn("px-4 py-4 sm:px-5", className)} {...props} />;
}
