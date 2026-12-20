export function forwardedFor(input: {
  peer: string;
  headers: Record<string, string | string[] | undefined>;
  trustProxy: boolean;
}): string;
