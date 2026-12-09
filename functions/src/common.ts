import type { Firestore } from "firebase-admin/firestore";
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";

/** Roles that manage a school (SPEC 3.2: assistant has deputy rights). */
export const STAFF_ADMIN_ROLES = ["director", "deputy", "assistant"];
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function requireAdmin(req: CallableRequest) {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  if (req.auth.token.admin !== true) throw new HttpsError("permission-denied", "Admin only.");
}

export function str(v: unknown, field: string, min: number, max: number): string {
  if (typeof v !== "string") throw new HttpsError("invalid-argument", `${field} must be a string.`);
  const s = v.trim();
  if (s.length < min || s.length > max) throw new HttpsError("invalid-argument", `${field} has an invalid length.`);
  return s;
}

/** Passes for the platform admin or an active director/deputy/assistant of the school. */
export async function assertSchoolStaff(db: Firestore, req: CallableRequest, schoolId: string) {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  if (req.auth.token.admin === true) return;
  const m = await db.doc(`schools/${schoolId}/members/${req.auth.uid}`).get();
  if (!m.exists || m.data()?.status !== "active" || !STAFF_ADMIN_ROLES.includes(m.data()?.role)) {
    throw new HttpsError("permission-denied", "Not allowed.");
  }
}
