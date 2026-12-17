import { describe, expect, it } from "vitest";
import {
  assignLocker,
  extendOwnAssignment,
  listDueReminders,
  markReminded,
} from "./index.js";
import { addUser, at, DAY, freshDb, T0 } from "./test-helpers.js";

function book(days: number) {
  const db = freshDb(2);
  const user = addUser(db, "budi@x.io");
  const result = assignLocker(
    db,
    { userId: user.id, lockerId: "A01", days, actor: user.id },
    T0,
  );
  if (!result.ok) throw new Error(result.message);
  return { db, user, assignment: result.value };
}

describe("listDueReminders", () => {
  it("lists nothing while the end is more than the window away", () => {
    const { db } = book(3);
    expect(listDueReminders(db, at(DAY))).toEqual([]);
  });

  it("lists an assignment ending inside the window with contact details", () => {
    const { db, assignment } = book(3);
    const due = listDueReminders(db, at(2 * DAY));
    expect(due).toEqual([
      {
        assignmentId: assignment.id,
        email: "budi@x.io",
        name: "budi",
        lockerLabel: assignment.lockerLabel,
        endsAt: at(3 * DAY).toISOString(),
      },
    ]);
  });

  it("treats a one day rental as due right away", () => {
    const { db } = book(1);
    expect(listDueReminders(db, T0)).toHaveLength(1);
  });

  it("skips ended, reminded and non-active assignments", () => {
    const { db, assignment } = book(1);
    expect(listDueReminders(db, at(DAY))).toEqual([]);
    markReminded(db, assignment.id, T0);
    expect(listDueReminders(db, T0)).toEqual([]);
  });

  it("accepts a custom window", () => {
    const { db } = book(3);
    expect(listDueReminders(db, at(DAY), 3 * DAY)).toHaveLength(1);
  });

  it("is due again after an extension once the new end comes near", () => {
    const { db, user } = book(1);
    const first = listDueReminders(db, T0)[0]!;
    markReminded(db, first.assignmentId, T0);
    extendOwnAssignment(db, user.id, 5, T0);
    expect(listDueReminders(db, at(DAY))).toEqual([]);
    expect(listDueReminders(db, at(5 * DAY + 1000))).toHaveLength(1);
  });
});
