import { randomBytes } from "node:crypto";
import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { assertSchoolStaff, str } from "./common";

/**
 * Class devices (SPEC: a shared tablet in a classroom). A device is an account with the role "classroom" that is
 * tied to one or more classes. It shows the pickup requests of those classes and anyone at the tablet may send a
 * child to the locker room (the teacher is not verified). Leadership creates, re-keys and removes devices; the
 * same account can be signed in on several tablets at once.
 */
const MAX_DEVICES = 30;
const PASSWORD_ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomString(n: number, alphabet: string) {
  const bytes = randomBytes(n);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

async function checkedClassIds(db: Firestore, schoolId: string, v: unknown): Promise<string[]> {
  if (!Array.isArray(v) || v.length < 1 || v.length > 30 || v.some((x) => typeof x !== "string" || x.length > 128)) {
    throw new HttpsError("invalid-argument", "Choose 1 to 30 classes.");
  }
  const ids = [...new Set(v as string[])];
  const docs = await Promise.all(ids.map((id) => db.doc(`schools/${schoolId}/classes/${id}`).get()));
  if (docs.some((d) => !d.exists)) throw new HttpsError("not-found", "Class not found.");
  return ids;
}

async function loadDevice(db: Firestore, schoolId: string, uid: string) {
  const ref = db.doc(`schools/${schoolId}/members/${uid}`);
  const m = (await ref.get()).data();
  if (!m || m.role !== "classroom") throw new HttpsError("not-found", "Class device not found.");
  return { ref, m };
}

export const createClassDevice = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const name = str(req.data?.name, "name", 1, 40);
  await assertSchoolStaff(db, req, schoolId);
  const classIds = await checkedClassIds(db, schoolId, req.data?.classIds);
  const existing = await db.collection(`schools/${schoolId}/members`).where("role", "==", "classroom").count().get();
  if (existing.data().count >= MAX_DEVICES) throw new HttpsError("resource-exhausted", "Too many class devices.");

  const email = `device-${randomString(10, "abcdefghjkmnpqrstuvwxyz23456789")}@device.bodyguard.invalid`;
  const password = randomString(12, PASSWORD_ALPHABET);
  const user = await getAuth().createUser({ email, password, emailVerified: true, displayName: name });
  const batch = db.batch();
  batch.set(db.doc(`users/${user.uid}`), {
    firstName: name, lastName: "", email, relation: "other", device: true, schoolIds: [schoolId], createdAt: FieldValue.serverTimestamp(),
  });
  batch.set(db.doc(`schools/${schoolId}/members/${user.uid}`), {
    firstName: name, lastName: "", email, role: "classroom", status: "active", classIds,
    requestedAt: FieldValue.serverTimestamp(), approvedBy: req.auth.uid, approvedAt: FieldValue.serverTimestamp(),
  });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: "device.created", actorId: req.auth.uid, targetId: user.uid, details: { classIds }, createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { uid: user.uid, email, password };
});

export const setClassDeviceClasses = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const uid = str(req.data?.uid, "uid", 1, 128);
  await assertSchoolStaff(db, req, schoolId);
  const { ref } = await loadDevice(db, schoolId, uid);
  const classIds = await checkedClassIds(db, schoolId, req.data?.classIds);
  await ref.update({ classIds });
  await db.collection(`schools/${schoolId}/auditLog`).add({ action: "device.classesChanged", actorId: req.auth.uid, targetId: uid, details: { classIds }, createdAt: FieldValue.serverTimestamp() });
  return { classIds };
});

export const resetClassDevicePassword = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const uid = str(req.data?.uid, "uid", 1, 128);
  await assertSchoolStaff(db, req, schoolId);
  const { m } = await loadDevice(db, schoolId, uid);
  const password = randomString(12, PASSWORD_ALPHABET);
  await getAuth().updateUser(uid, { password });
  await getAuth().revokeRefreshTokens(uid); // signs the device out everywhere; it must log in with the new password
  await db.collection(`schools/${schoolId}/auditLog`).add({ action: "device.passwordReset", actorId: req.auth.uid, targetId: uid, details: {}, createdAt: FieldValue.serverTimestamp() });
  return { email: m.email as string, password };
});
