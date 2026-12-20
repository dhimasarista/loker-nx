import { describe, expect, it } from "vitest";
import { addUser, at, freshDb, T0 } from "./test-helpers.js";
import {
  RATE_LIMITS,
  changePassword,
  hashPassword,
  hitRateLimit,
  updatePasswordHash,
} from "./index.js";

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
