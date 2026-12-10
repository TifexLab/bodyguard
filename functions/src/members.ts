import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { assertSchoolStaff, str } from "./common";
import { normalizeJoinCode } from "./joinCode";

const ASSIGNABLE_ROLES = ["deputy", "assistant", "teacher", "gate", "parent"];
/** Only the platform admin may make someone a director or change a director's role. */
const ROLES_BY_ADMIN = [...ASSIGNABLE_ROLES, "director"];
const MAX_FAILED_ATTEMPTS = 10;
const ATTEMPT_WINDOW_MS = 60 * 60 * 1000;

/** Throttles wrong join codes per user so codes cannot be guessed (10 misses per hour). */
export async function guardAttempts(db: Firestore, uid: string) {
  const d = (await db.doc(`joinAttempts/${uid}`).get()).data();
  if (d && Date.now() - d.windowStart < ATTEMPT_WINDOW_MS && d.count >= MAX_FAILED_ATTEMPTS) {
    throw new HttpsError("resource-exhausted", "Too many wrong codes. Try again later.");
  }
}
export async function recordFailure(db: Firestore, uid: string) {
  const ref = db.doc(`joinAttempts/${uid}`);
  await db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data();
    const fresh = !d || Date.now() - d.windowStart >= ATTEMPT_WINDOW_MS;
    tx.set(ref, { count: fresh ? 1 : d!.count + 1, windowStart: fresh ? Date.now() : d!.windowStart });
  });
}

/** A signed-in user with a verified e-mail asks to join a school by its join code. Approval is manual. */
export const requestJoin = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  if (req.auth.token.email_verified !== true) throw new HttpsError("failed-precondition", "E-mail is not verified.");
  const uid = req.auth.uid;
  const db = getFirestore();
  await guardAttempts(db, uid);

  const code = normalizeJoinCode(str(req.data?.code, "code", 1, 40));
  const codeDoc = code ? await db.doc(`joinCodes/${code}`).get() : null;
  const school = codeDoc?.exists ? await db.doc(`schools/${codeDoc.data()!.schoolId}`).get() : null;
  if (!school?.exists || school.data()!.status !== "active") {
    await recordFailure(db, uid);
    throw new HttpsError("not-found", "Unknown school code."); // same answer for every failure: no hints
  }
  const schoolId = school.id;
  const schoolName = school.data()!.name as string;

  const existing = await db.doc(`schools/${schoolId}/members/${uid}`).get();
  if (existing.exists) {
    if (existing.data()!.status === "blocked") throw new HttpsError("permission-denied", "Not allowed.");
    return { schoolId, schoolName, status: existing.data()!.status as string };
  }
  const profile = (await db.doc(`users/${uid}`).get()).data() ?? {};
  const batch = db.batch();
  batch.set(db.doc(`schools/${schoolId}/members/${uid}`), {
    status: "pending",
    schoolName, // lets a pending user see where they applied (they cannot read the school itself)
    firstName: profile.firstName ?? "",
    lastName: profile.lastName ?? "",
    email: req.auth.token.email ?? "",
    requestedAt: FieldValue.serverTimestamp(),
  });
  batch.set(db.doc(`users/${uid}`), { schoolIds: FieldValue.arrayUnion(schoolId) }, { merge: true });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: "member.joinRequested", actorId: uid, targetId: uid, details: {}, createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  await db.doc(`joinAttempts/${uid}`).delete();
  return { schoolId, schoolName, status: "pending" };
});

/** Director, deputy or assistant approves (assigning a role) or rejects a pending join request. */
export const reviewMember = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const uid = str(req.data?.uid, "uid", 1, 128);
  const decision = req.data?.decision;
  if (decision !== "approve" && decision !== "reject") throw new HttpsError("invalid-argument", "Invalid decision.");
  await assertSchoolStaff(db, req, schoolId);
  if (uid === req.auth.uid) throw new HttpsError("permission-denied", "You cannot review your own request.");

  const ref = db.doc(`schools/${schoolId}/members/${uid}`);
  const member = await ref.get();
  if (!member.exists || member.data()!.status !== "pending") throw new HttpsError("failed-precondition", "No pending request.");
  const audit = db.collection(`schools/${schoolId}/auditLog`).doc();

  if (decision === "reject") {
    const batch = db.batch();
    batch.delete(ref);
    batch.set(db.doc(`users/${uid}`), { schoolIds: FieldValue.arrayRemove(schoolId) }, { merge: true });
    batch.set(audit, { action: "member.rejected", actorId: req.auth.uid, targetId: uid, details: {}, createdAt: FieldValue.serverTimestamp() });
    await batch.commit();
    return { status: "rejected" };
  }

  const role = req.data?.role;
  const allowed = req.auth.token.admin === true ? ROLES_BY_ADMIN : ASSIGNABLE_ROLES;
  if (typeof role !== "string" || !allowed.includes(role)) throw new HttpsError("invalid-argument", "Invalid role.");
  if (role !== "parent") {
    // Staff belong to one school only (SPEC 4.4).
    const otherIds = ((await db.doc(`users/${uid}`).get()).data()?.schoolIds ?? []).filter((id: string) => id !== schoolId);
    for (const id of otherIds) {
      const o = (await db.doc(`schools/${id}/members/${uid}`).get()).data();
      if (o?.status === "active" && o.role !== "parent") {
        throw new HttpsError("failed-precondition", "Staff can belong to one school only.");
      }
    }
  }
  const batch = db.batch();
  batch.update(ref, { role, status: "active", approvedBy: req.auth.uid, approvedAt: FieldValue.serverTimestamp() });
  batch.set(audit, { action: "member.approved", actorId: req.auth.uid, targetId: uid, details: { role }, createdAt: FieldValue.serverTimestamp() });
  await batch.commit();
  return { status: "active", role };
});

/** Staff belong to one school only (SPEC 4.4): refuses a staff role if the user is already staff elsewhere. */
async function assertNotStaffElsewhere(db: Firestore, schoolId: string, uid: string) {
  const otherIds = ((await db.doc(`users/${uid}`).get()).data()?.schoolIds ?? []).filter((id: string) => id !== schoolId);
  for (const id of otherIds) {
    const o = (await db.doc(`schools/${id}/members/${uid}`).get()).data();
    if (o?.status === "active" && o.role !== "parent") throw new HttpsError("failed-precondition", "Staff can belong to one school only.");
  }
}

/** Changes the role of an active member. Directors can only be created or changed by the platform admin. */
export const changeMemberRole = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const uid = str(req.data?.uid, "uid", 1, 128);
  const role = req.data?.role;
  await assertSchoolStaff(db, req, schoolId);
  const isAdmin = req.auth.token.admin === true;
  if (typeof role !== "string" || !(isAdmin ? ROLES_BY_ADMIN : ASSIGNABLE_ROLES).includes(role)) throw new HttpsError("invalid-argument", "Invalid role.");
  if (uid === req.auth.uid) throw new HttpsError("permission-denied", "You cannot change your own role.");

  const ref = db.doc(`schools/${schoolId}/members/${uid}`);
  const m = (await ref.get()).data();
  if (!m || m.status !== "active") throw new HttpsError("failed-precondition", "Not an active member.");
  if (m.role === "director" && !isAdmin) throw new HttpsError("permission-denied", "Only the admin can change a director.");
  if (m.role === "classroom") throw new HttpsError("failed-precondition", "A class device has no other role.");
  if (m.role === role) return { role };
  if (role !== "parent") await assertNotStaffElsewhere(db, schoolId, uid);

  const batch = db.batch();
  const update: Record<string, unknown> = { role };
  // Leaving the teacher/assistant roles removes the person from all classes.
  if (!["teacher", "assistant"].includes(role) && Array.isArray(m.classIds) && m.classIds.length > 0) {
    for (const classId of m.classIds as string[]) {
      batch.update(db.doc(`schools/${schoolId}/classes/${classId}`), { [`teachers.${uid}`]: FieldValue.delete(), teacherIds: FieldValue.arrayRemove(uid) });
    }
    update.classIds = [];
  }
  batch.update(ref, update);
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: "member.roleChanged", actorId: req.auth.uid, targetId: uid, details: { from: m.role, to: role }, createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { role };
});
