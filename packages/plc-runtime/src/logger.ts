export type LogContext = Readonly<Record<string, unknown>>;

export type Logger = {
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  error(message: string, context?: LogContext): void;
};

type Sink = { write(line: string): unknown };

export type LoggerOptions = {
  readonly out?: Sink;
  readonly err?: Sink;
  readonly clock?: () => Date;
};

/** One timestamped line per entry: info to stdout, warn and error to stderr. */
export function createLogger(options: LoggerOptions = {}): Logger {
  const out = options.out ?? process.stdout;
  const err = options.err ?? process.stderr;
  const clock = options.clock ?? (() => new Date());
  const line = (level: string, message: string, context?: LogContext) => {
    const extra = context ? ` ${safeJson(context)}` : "";
    return `${clock().toISOString()} ${level} ${message}${extra}\n`;
  };
  return {
    info: (message, context) => out.write(line("INFO", message, context)),
    warn: (message, context) => err.write(line("WARN", message, context)),
    error: (message, context) => err.write(line("ERROR", message, context)),
  };
}

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return "[unserialisable context]";
  }
}
