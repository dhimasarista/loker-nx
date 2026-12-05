import { verifySignedToken } from "@loker/signed-token";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addUser,
  makeRequest,
  sessionCookie,
  useMemoryDb,
} from "@/test/helpers";
import { setDb } from "./db";
import { getEnv } from "./env";
import { PRESENCE_COOKIE, createKioskQrToken } from "./presence";
import {
  SCAN_DASHBOARD_LOCATION,
  SCAN_EXPIRED_LOCATION,
  SCAN_LOGIN_LOCATION,
  handleScan,
} from "./scan-handler";

function presenceFrom(response: Response): string | undefined {
  const header = response.headers.get("set-cookie") ?? "";
  const match = new RegExp(`${PRESENCE_COOKIE}=([^;]+)`).exec(header);
  return match?.[1];
}

describe("GET /scan", () => {
  beforeEach(() => {
    useMemoryDb();
  });
  afterEach(() => setDb(undefined));

  it("sets the presence cookie and redirects a logged-in user to the dashboard", () => {
    const db = useMemoryDb();
    const { token } = addUser(db, "u@contoh.com");
    const qr = createKioskQrToken(new Date()).token;
    const response = handleScan(
      makeRequest(`/scan?t=${qr}`, { cookies: sessionCookie(token) }),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(SCAN_DASHBOARD_LOCATION);
    const cookie = presenceFrom(response);
    expect(cookie).toBeDefined();
    const verified = verifySignedToken(cookie ?? "", {
      purpose: "presence",
      secret: getEnv().QR_SECRET,
      now: new Date(),
    });
    expect(verified.ok).toBe(true);
    const header = response.headers.get("set-cookie") ?? "";
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=lax/i);
    expect(header).toMatch(/Max-Age=600/);
  });

  it("still sets the cookie but sends a guest to login first", () => {
    const qr = createKioskQrToken(new Date()).token;
    const response = handleScan(makeRequest(`/scan?t=${qr}`));
    expect(response.headers.get("location")).toBe(SCAN_LOGIN_LOCATION);
    expect(presenceFrom(response)).toBeDefined();
  });

  it("rejects an expired QR token without a cookie", () => {
    const old = createKioskQrToken(new Date(Date.now() - 60_000)).token;
    const response = handleScan(makeRequest(`/scan?t=${old}`));
    expect(response.headers.get("location")).toBe(SCAN_EXPIRED_LOCATION);
    expect(presenceFrom(response)).toBeUndefined();
  });

  it("rejects a missing or forged token", () => {
    expect(handleScan(makeRequest("/scan")).headers.get("location")).toBe(
      SCAN_EXPIRED_LOCATION,
    );
    expect(
      handleScan(makeRequest("/scan?t=abc.def")).headers.get("location"),
    ).toBe(SCAN_EXPIRED_LOCATION);
  });

  it("rate limits scans per IP", () => {
    const request = () =>
      makeRequest("/scan", { headers: { "x-forwarded-for": "10.0.0.9" } });
    const statuses = Array.from(
      { length: 31 },
      () => handleScan(request()).status,
    );
    expect(statuses[29]).toBe(303);
    expect(statuses[30]).toBe(429);
  });
});
