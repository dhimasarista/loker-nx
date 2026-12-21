/**
 * Turns nodes7's per-item quality ("OK", or "BAD <code>" with the S7 item
 * return code in decimal) into a plain English hint. The code is the one a
 * CPU puts in each data item of a read response (0xFF = success).
 */

const WORD_BYTES = 2;
const NO_DATA = 255;

function hex(code: number): string {
  return `0x${code.toString(16).toUpperCase().padStart(2, "0")}`;
}

function parseItem(item: string): { db: string; offset: number } | null {
  const match = /^DB(\d+),WORD(\d+)$/.exec(item);
  if (!match) return null;
  return { db: `DB${match[1]}`, offset: Number(match[2]) };
}

function hintFor(code: number, item: string): string {
  const parsed = parseItem(item);
  const db = parsed?.db ?? "the DB";
  const need = parsed ? parsed.offset + WORD_BYTES : WORD_BYTES;
  switch (code) {
    case 0x03:
      return 'access denied - the DB is "Optimized block access" or PUT/GET/protection blocks it';
    case 0x05:
      return `address out of range - ${db} is smaller than offset+2 (needs at least ${need} bytes)`;
    case 0x06:
      return "data type not supported by the CPU for this address";
    case 0x07:
      return "data type inconsistent - length or type does not match the address";
    case 0x0a:
      return `object does not exist - ${db} is not in the CPU`;
    case 0x01:
      return "hardware fault in the CPU";
    case 0x08:
      return "data type inconsistent";
    default:
      return "unknown S7 return code";
  }
}

/** One bad item: "DB1,WORD0: access denied (0x03) - ...". */
export function describeBadItem(
  item: string,
  quality: unknown,
  responseCode?: number,
): string {
  const text = typeof quality === "string" ? quality : String(quality ?? "");
  const match = /^BAD (\d+)$/.exec(text);
  if (!match) return `${item}: ${text === "" ? "no value" : text}`;
  // nodes7 reports every refused item as "BAD 255"; the CPU's own code is
  // only kept in the request item's errCode, which the caller digs out.
  const code = responseCode ?? Number(match[1]);
  if (code === NO_DATA) {
    return `${item}: no data returned (0xFF in nodes7 means the CPU sent no item) - check the item address and the connection`;
  }
  const hint = hintFor(code, item);
  const [label, ...rest] = hint.split(" - ");
  const tail = rest.length > 0 ? ` - ${rest.join(" - ")}` : "";
  return `${item}: ${label} (${hex(code)})${tail}`;
}

/** The request items nodes7 keeps after a read (internal, see nodes7.d.ts). */
export type S7RequestItem = {
  readonly dbNumber?: number;
  readonly offset?: number;
  readonly byteLength?: number;
  readonly errCode?: unknown;
};

const RESPONSE_CODE = /^Invalid Response Code - (\d+)$/;

/**
 * The S7 item return code per address, from the request items nodes7 keeps
 * in `readPacketArray`. nodes7 merges neighbouring words into one request,
 * so an address takes the code of the request that covers it.
 */
export function responseCodes(
  addresses: readonly string[],
  packets: readonly { itemList?: readonly S7RequestItem[] }[] | undefined,
): Map<string, number> {
  const found = new Map<string, number>();
  const requests = (packets ?? []).flatMap((p) => p.itemList ?? []);
  for (const address of addresses) {
    const parsed = /^DB(\d+),WORD(\d+)$/.exec(address);
    if (!parsed) continue;
    const db = Number(parsed[1]);
    const offset = Number(parsed[2]);
    for (const r of requests) {
      const match =
        typeof r.errCode === "string" ? RESPONSE_CODE.exec(r.errCode) : null;
      const start = r.offset ?? -1;
      const covers =
        r.dbNumber === db &&
        offset >= start &&
        offset < start + (r.byteLength ?? 0);
      if (match && covers) found.set(address, Number(match[1]));
    }
  }
  return found;
}
