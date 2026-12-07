import { describe, expect, it } from "vitest";
import { DAY, addUser, at, freshDb, gatewayUp, T0 } from "./test-helpers.js";
import {
  RATE_LIMITS,
  assignLocker,
  changePassword,
  expireAssignments,
  getCommand,
  hashPassword,
  hitRateLimit,
  releaseLockerByAdmin,
  releaseOwnLocker,
  requestUnlock,
  updatePasswordHash,
} from "./index.js";

function holdAndRequest(db: ReturnType<typeof freshDb>) {
  const budi = addUser(db, "budi@x.id");
  assignLocker(
    db,
    { userId: budi.id, lockerId: "A01", days: 1, actor: budi.id },
    T0,
  );
  gatewayUp(db);
  const result = requestUnlock(db, budi, "A01", T0);
  if (!result.ok) throw new Error(result.message);
  return { budi, commandId: result.value.commandId };
}

describe("a locker changing hands cancels queued unlocks", () => {
  it("on admin release", () => {
    const db = freshDb(1);
    const { commandId } = holdAndRequest(db);
    releaseLockerByAdmin(db, "A01", "admin", at(1000));
    expect(getCommand(db, commandId)).toMatchObject({
      status: "expired",
      error: "locker changed hands",
    });
  });

  it("on the holder's own release", () => {
    const db = freshDb(1);
    const { budi, commandId } = holdAndRequest(db);
    releaseOwnLocker(db, budi.id, at(1000));
    expect(getCommand(db, commandId)?.status).toBe("expired");
  });

  it("on expiry of the booking", () => {
    const db = freshDb(1);
    const { commandId } = holdAndRequest(db);
    expect(expireAssignments(db, at(DAY))).toBe(1);
    expect(getCommand(db, commandId)?.status).toBe("expired");
  });

  it("does not touch commands already sent", () => {
    const db = freshDb(1);
    const { commandId } = holdAndRequest(db);
    db.prepare("UPDATE commands SET status = 'sent' WHERE id = ?").run(
      commandId,
    );
    releaseLockerByAdmin(db, "A01", "admin", at(1000));
    expect(getCommand(db, commandId)?.status).toBe("sent");
  });
});

describe("expireAssignments", () => {
  it("does nothing, without a write, when no booking is due", () => {
    const db = freshDb(1);
    expect(expireAssignments(db, T0)).toBe(0);
    expect(db.isTransaction).toBe(false);
  });
});

describe("rate limits", () => {
  it("prunes windows older than the longest rule", () => {
    const db = freshDb(1);
    hitRateLimit(db, "register:10.0.0.1", RATE_LIMITS.register, T0);
    hitRateLimit(db, "scan:10.0.0.2", RATE_LIMITS.scan, at(2 * 60 * 60 * 1000));
    const keys = db.prepare("SELECT key FROM rate_limits").all() as {
      key: string;
    }[];
    expect(keys.map((k) => k.key)).toEqual(["scan:10.0.0.2"]);
  });

  it("limits password change attempts per user", async () => {
    const db = freshDb(1);
    const budi = addUser(db, "budi@x.id");
    updatePasswordHash(db, budi.id, await hashPassword("lama-12345"));
    const attempt = () =>
      changePassword(
        db,
        {
          userId: budi.id,
          currentPassword: "salah-12345",
          newPassword: "baru-12345",
          keepToken: "t",
        },
        T0,
      );
    for (let i = 0; i < RATE_LIMITS.changePassword.limit; i++) {
      expect(await attempt()).toMatchObject({ code: "forbidden" });
    }
    expect(await attempt()).toMatchObject({ code: "rate_limited" });
  });
});
