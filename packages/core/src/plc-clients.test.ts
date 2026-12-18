import { describe, expect, it } from "vitest";
import {
  approvePlcClient,
  isAllowed,
  listApprovedIps,
  listAudit,
  listPlcClients,
  listUnnotifiedPending,
  markPlcClientsNotified,
  MAX_PLC_CLIENTS,
  recordAttempt,
  rejectPlcClient,
  revokePlcClient,
} from "./index.js";
import { at, freshDb } from "./test-helpers.js";

describe("plc clients", () => {
  it("keeps one pending row per ip and counts attempts", () => {
    const db = freshDb(1);
    recordAttempt(db, "10.0.0.5", 1, at(0));
    recordAttempt(db, "10.0.0.5", null, at(5000));
    const [row, ...rest] = listPlcClients(db);
    expect(rest).toEqual([]);
    expect(row).toMatchObject({
      ip: "10.0.0.5",
      status: "pending",
      unitId: 1,
      attempts: 2,
      firstSeen: at(0).toISOString(),
      lastSeen: at(5000).toISOString(),
    });
    expect(isAllowed(db, "10.0.0.5")).toBe(false);
  });

  it("approves, revokes and writes audit rows", () => {
    const db = freshDb(1);
    recordAttempt(db, "10.0.0.5", 1, at(0));
    expect(approvePlcClient(db, "10.0.0.5", "admin-1", at(1)).ok).toBe(true);
    expect(isAllowed(db, "10.0.0.5")).toBe(true);
    expect(listApprovedIps(db)).toEqual(["10.0.0.5"]);
    expect(revokePlcClient(db, "10.0.0.5", "admin-1", at(2)).ok).toBe(true);
    expect(isAllowed(db, "10.0.0.5")).toBe(false);
    expect(
      listAudit(db, 10)
        .filter((a) => a.action.startsWith("plc_client_"))
        .map((a) => [a.action, a.detail]),
    ).toEqual([
      ["plc_client_revoke", "10.0.0.5"],
      ["plc_client_approve", "10.0.0.5"],
    ]);
  });

  it("keeps a rejected ip rejected when it tries again, and allows a later approve", () => {
    const db = freshDb(1);
    recordAttempt(db, "10.0.0.6", 1, at(0));
    expect(rejectPlcClient(db, "10.0.0.6", "a", at(1)).ok).toBe(true);
    recordAttempt(db, "10.0.0.6", 1, at(2));
    expect(listPlcClients(db)[0]).toMatchObject({
      status: "rejected",
      attempts: 2,
    });
    expect(approvePlcClient(db, "10.0.0.6", "a", at(3)).ok).toBe(true);
  });

  it("refuses wrong transitions and unknown ips", () => {
    const db = freshDb(1);
    expect(approvePlcClient(db, "1.1.1.1", "a", at(0))).toMatchObject({
      code: "not_found",
    });
    recordAttempt(db, "10.0.0.5", 1, at(0));
    expect(revokePlcClient(db, "10.0.0.5", "a", at(1))).toMatchObject({
      code: "conflict",
    });
    approvePlcClient(db, "10.0.0.5", "a", at(2));
    expect(rejectPlcClient(db, "10.0.0.5", "a", at(3))).toMatchObject({
      code: "conflict",
    });
    expect(
      listAudit(db, 10).filter((a) => a.action.startsWith("plc_client_")),
    ).toHaveLength(1);
  });

  it("caps the table, dropping the oldest unapproved rows only", () => {
    const db = freshDb(1);
    recordAttempt(db, "10.9.9.9", 1, at(0));
    approvePlcClient(db, "10.9.9.9", "a", at(1));
    for (let i = 0; i < MAX_PLC_CLIENTS + 20; i++) {
      recordAttempt(
        db,
        `10.1.${Math.floor(i / 250)}.${i % 250}`,
        1,
        at(10 + i),
      );
    }
    const rows = listPlcClients(db);
    expect(rows).toHaveLength(MAX_PLC_CLIENTS);
    expect(isAllowed(db, "10.9.9.9")).toBe(true);
    expect(rows.some((r) => r.ip === "10.1.0.0")).toBe(false);
    expect(rows.some((r) => r.ip === "10.1.0.219")).toBe(true);
  });

  it("lists pending ips once until marked notified", () => {
    const db = freshDb(1);
    recordAttempt(db, "10.0.0.5", 1, at(0));
    recordAttempt(db, "10.0.0.6", 1, at(1));
    expect(listUnnotifiedPending(db).map((c) => c.ip)).toEqual([
      "10.0.0.5",
      "10.0.0.6",
    ]);
    markPlcClientsNotified(db, ["10.0.0.5"], at(2));
    recordAttempt(db, "10.0.0.5", 1, at(3));
    expect(listUnnotifiedPending(db).map((c) => c.ip)).toEqual(["10.0.0.6"]);
  });
});
