import { verifySignedToken } from "@loker/signed-token";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KIOSK_TOKEN, plcUp, makeRequest, useMemoryDb } from "@/test/helpers";
import { setDb } from "./db";
import { getEnv } from "./env";
import {
  handleKioskEvents,
  handleKioskLockers,
  handleKioskQr,
  publicBaseUrl,
} from "./kiosk-handlers";

const AUTH = { authorization: `Bearer ${KIOSK_TOKEN}` };

describe("kiosk endpoints", () => {
  beforeEach(() => {
    plcUp(useMemoryDb());
  });
  afterEach(() => {
    setDb(undefined);
    vi.unstubAllEnvs();
  });

  it.each([
    ["qr", handleKioskQr],
    ["lockers", handleKioskLockers],
    ["events", handleKioskEvents],
  ])("%s rejects a missing or wrong token", async (_name, handler) => {
    const none = handler(makeRequest("/api/kiosk/x"));
    const wrong = handler(
      makeRequest("/api/kiosk/x", {
        headers: { authorization: "Bearer wrong-token" },
      }),
    );
    expect(none.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect((await wrong.json()).error.code).toBe("unauthorized");
  });

  it("qr returns a signed scan URL with the contract shape", async () => {
    const response = handleKioskQr(
      makeRequest("/api/kiosk/qr", { headers: AUTH }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(
      ["expiresAt", "refreshSeconds", "url"].sort(),
    );
    expect(body.refreshSeconds).toBe(20);
    const url = new URL(body.url);
    expect(url.origin).toBe("http://192.168.1.10:3000");
    expect(url.pathname).toBe("/scan");
    const verified = verifySignedToken(url.searchParams.get("t") ?? "", {
      purpose: "kiosk_qr",
      secret: getEnv().QR_SECRET,
      now: new Date(),
    });
    expect(verified.ok).toBe(true);
    const ttl = Date.parse(body.expiresAt) - Date.now();
    expect(ttl).toBeGreaterThan(40_000);
    expect(ttl).toBeLessThanOrEqual(45_000);
  });

  it("prefers PUBLIC_BASE_URL for the QR host", () => {
    vi.stubEnv("PUBLIC_BASE_URL", "http://loker.lan:8080/");
    expect(publicBaseUrl(makeRequest("/api/kiosk/qr"))).toBe(
      "http://loker.lan:8080",
    );
  });

  it("lockers returns the snapshot without PLC wiring", async () => {
    const response = handleKioskLockers(
      makeRequest("/api/kiosk/lockers", { headers: AUTH }),
    );
    const body = await response.json();
    expect(body.plc).toEqual({ online: true });
    expect(body.gateway).toEqual({ online: true, plcOnline: true });
    expect(body.wifiName).toBe("LOKER-TEST");
    expect(typeof body.generatedAt).toBe("string");
    expect(body.lockers).toHaveLength(3);
    expect(Object.keys(body.lockers[0]).sort()).toEqual(
      ["door", "id", "label", "status"].sort(),
    );
  });

  it("events opens an event stream", async () => {
    const controller = new AbortController();
    const response = handleKioskEvents(
      makeRequest("/api/kiosk/events", {
        headers: AUTH,
        signal: controller.signal,
      }),
    );
    expect(response.headers.get("content-type")).toMatch(/text\/event-stream/);
    controller.abort();
    await response.body?.cancel();
  });
});
