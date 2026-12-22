import {
  RATE_LIMITS,
  applyDoorStates,
  SCAN_MESSAGES,
  createUser,
  openDatabase,
  recordHeartbeat,
  saveHelpSettings,
  seedLockers,
  type Database,
  type User,
} from "@loker/core";
import { afterEach, describe, expect, it } from "vitest";
import { GET as getHelp } from "@/app/api/hmi/help/route";
import { GET as getLockers } from "@/app/api/hmi/lockers/route";
import { POST as postScan } from "@/app/api/hmi/scan/route";
import { setDb } from "./db";
import { MAX_SCAN_BODY_BYTES } from "./hmi-routes";
import { HMI_READ_RATE } from "./hmi-status";

const BASE = "http://192.168.1.10:3000";

function setup(): { db: Database; user: User } {
  const db = openDatabase(":memory:");
  seedLockers(db, 3, new Date());
  recordHeartbeat(db, true, new Date());
  const created = createUser(
    db,
    {
      email: "budi@example.test",
      name: "Budi Santoso",
      passwordHash: "x",
      role: "user",
    },
    new Date(),
  );
  if (!created.ok) throw new Error(created.message);
  setDb(db);
  return { db, user: created.value };
}

afterEach(() => setDb(undefined));

function get(path: string, ip = "10.0.0.9"): Request {
  return new Request(BASE + path, { headers: { "x-forwarded-for": ip } });
}

function post(body: string, ip = "10.0.0.9"): Request {
  return new Request(BASE + "/api/hmi/scan", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body,
  });
}

describe("GET /api/hmi/lockers", () => {
  it("returns the cells without help, no-store, no CORS", async () => {
    setup();
    const res = getLockers(get("/api/hmi/lockers"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(["lockers", "doorWarning"]);
    expect(body.lockers).toEqual([
      { id: "A01", label: "LOKER-01", state: "available" },
      { id: "A02", label: "LOKER-02", state: "available" },
      { id: "A03", label: "LOKER-03", state: "available" },
    ]);
  });

  it("answers 429 with Retry-After past the per-IP budget", () => {
    setup();
    for (let i = 0; i < HMI_READ_RATE.limit; i++) {
      getLockers(get("/api/hmi/lockers", "7.7.7.7"));
    }
    const res = getLockers(get("/api/hmi/lockers", "7.7.7.7"));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

describe("HMI routes for local callers", () => {
  it.each(["local", "127.0.0.1", "192.168.16.30"])(
    "never answer 429 to %s",
    async (ip) => {
      setup();
      for (let i = 0; i < HMI_READ_RATE.limit + 30; i++) {
        expect(getLockers(get("/api/hmi/lockers", ip)).status).toBe(200);
        expect(getHelp(get("/api/hmi/help", ip)).status).toBe(200);
      }
      for (let i = 0; i < RATE_LIMITS.scan.limit + 30; i++) {
        const res = await postScan(
          post(JSON.stringify({ code: `X${i}`, intent: "retrieve" }), ip),
        );
        expect(res.status).not.toBe(429);
      }
    },
  );
});

describe("GET /api/hmi/help", () => {
  it("returns title and lines", async () => {
    const { db } = setup();
    saveHelpSettings(db, { whatsapp: "0812 3456" }, "admin", new Date());
    const res = getHelp(get("/api/hmi/help"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      title: "Butuh bantuan?",
      lines: [{ label: "WhatsApp", value: "08123456", large: true }],
    });
  });
});

describe("POST /api/hmi/scan", () => {
  it("assigns a locker and answers 200 with the first name", async () => {
    const { user } = setup();
    const res = await postScan(
      post(
        JSON.stringify({
          code: user.barcode,
          intent: "store",
          lockerId: "A02",
        }),
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      ok: true,
      action: "assign",
      lockerId: "A02",
      lockerLabel: "LOKER-02",
      firstName: "Budi",
      instruction: "Taruh barangmu, lalu tutup pintu.",
    });
  });

  it("maps core failures to their status", async () => {
    setup();
    const unknown = await postScan(
      post(JSON.stringify({ code: "LKZZZZZZZZZZ", intent: "retrieve" })),
    );
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({
      ok: false,
      code: "not_found",
      message: SCAN_MESSAGES.unknown,
      chooseAgain: false,
    });
  });

  it("answers 503 while the PLC loop is down", async () => {
    const { db, user } = setup();
    db.prepare("DELETE FROM plc_status").run();
    const res = await postScan(
      post(JSON.stringify({ code: user.barcode, intent: "retrieve" })),
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "device_offline" });
  });

  it("refuses invalid JSON, a bad shape and unknown keys with 400", async () => {
    setup();
    const bodies = [
      "not json",
      "",
      JSON.stringify({ code: "LK1", intent: "steal" }),
      JSON.stringify({ code: "LK1", intent: "store", admin: true }),
    ];
    for (const body of bodies) {
      const res = await postScan(post(body));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        ok: false,
        code: "validation_failed",
      });
    }
  });

  it("refuses a body over the cap with 413", async () => {
    setup();
    const big = JSON.stringify({
      code: "x".repeat(MAX_SCAN_BODY_BYTES),
      intent: "store",
    });
    const res = await postScan(post(big));
    expect(res.status).toBe(413);
  });

  it("answers 429 with Retry-After past the per-IP scan limit", async () => {
    setup();
    for (let i = 0; i < RATE_LIMITS.scan.limit; i++) {
      await postScan(
        post(JSON.stringify({ code: `X${i}`, intent: "retrieve" }), "8.8.8.8"),
      );
    }
    const res = await postScan(
      post(
        JSON.stringify({ code: "LKZZZZZZZZZZ", intent: "retrieve" }),
        "8.8.8.8",
      ),
    );
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await res.json()).toMatchObject({ code: "rate_limited" });
  });
});

describe("door open warning over HTTP", () => {
  it("GET lockers lists doorWarning and POST scan answers 423 door_open", async () => {
    const { db, user } = setup();
    const empty = (await (
      await getLockers(get("/api/hmi/lockers"))
    ).json()) as {
      doorWarning: string[];
    };
    expect(empty.doorWarning).toEqual([]);
    applyDoorStates(
      db,
      [{ lockerId: "A02", door: "open" }],
      new Date(Date.now() - 120_000),
    );
    const res = await getLockers(get("/api/hmi/lockers"));
    const body = (await res.json()) as {
      doorWarning: string[];
      lockers: unknown[];
    };
    expect(body.doorWarning).toEqual(["LOKER-02"]);
    expect(body.lockers).toHaveLength(3);
    const scan = await postScan(
      post(JSON.stringify({ code: user.barcode, intent: "store" })),
    );
    expect(scan.status).toBe(423);
    expect(await scan.json()).toMatchObject({ ok: false, code: "door_open" });
  });
});
