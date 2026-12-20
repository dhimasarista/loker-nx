import {
  getUserStatus,
  type Database,
  type User,
  type UserStatus,
} from "@loker/core";

/**
 * The user's status page: their barcode and their locker, if any. A session
 * whose user row vanished mid-request still shows the barcode it carried.
 */
export function loadUserStatus(
  db: Database,
  user: Pick<User, "id" | "barcode">,
): UserStatus {
  return (
    getUserStatus(db, user.id) ?? { barcode: user.barcode, assignment: null }
  );
}
