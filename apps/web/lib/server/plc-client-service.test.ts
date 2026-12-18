import { listPlcClients, recordAttempt, type Database } from "@loker/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addUser, useMemoryDb } from "@/test/helpers";
import { setDb } from "./db";
import { adminDecidePlcClient } from "./plc-client-service";

const NOW = new Date("2026-12-18T10:00:00.000Z");

describe("adminDecidePlcClient", () => {
  let db: Database;
  beforeEach(() => {
    db = useMemoryDb();
    recordAttempt(db, "10.0.0.5", 1, NOW);
  });
  afterEach(() => setDb(undefined));

  it("lets an admin approve, then revoke", () => {
    const admin = addUser(db, "admin@contoh.com", "admin").user;
    expect(adminDecidePlcClient(db, admin, "approve", "10.0.0.5", NOW)).toEqual(
      { status: "ok", message: "Client 10.0.0.5 disetujui" },
    );
    expect(listPlcClients(db)[0]?.status).toBe("approved");
    expect(adminDecidePlcClient(db, admin, "revoke", "10.0.0.5", NOW)).toEqual({
      status: "ok",
      message: "Client 10.0.0.5 dicabut izinnya",
    });
    expect(listPlcClients(db)[0]?.status).toBe("rejected");
  });

  it("refuses a non-admin and leaves the row alone", () => {
    const user = addUser(db, "budi@contoh.com").user;
    expect(adminDecidePlcClient(db, user, "approve", "10.0.0.5", NOW)).toEqual({
      status: "error",
      message: "Hanya admin yang boleh melakukan ini",
    });
    expect(listPlcClients(db)[0]?.status).toBe("pending");
  });

  it("reports an unknown ip and a wrong transition", () => {
    const admin = addUser(db, "admin@contoh.com", "admin").user;
    expect(
      adminDecidePlcClient(db, admin, "approve", "9.9.9.9", NOW).status,
    ).toBe("error");
    expect(
      adminDecidePlcClient(db, admin, "revoke", "10.0.0.5", NOW).status,
    ).toBe("error");
  });
});
