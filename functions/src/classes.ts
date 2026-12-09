import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { assertSchoolStaff, str } from "./common";

const CLASS_TEACHER_ROLES = ["teacher", "assistant"];

/** Class names are free text but must not be blank; unique per school ignoring case ("1a" == "1A"). */
function className(v: unknown): string {
  return str(v, "name", 1, 40).replace(/\s+/g, " ");
}

async function assertNameFree(db: Firestore, schoolId: string, name: string, exceptId?: string) {
  const dup = await db.collection(`schools/${schoolId}/classes`).where("nameLower", "==", name.toLowerCase()).get();
  if (dup.docs.some((d) => d.id !== exceptId)) throw new HttpsError("already-exists", "A class with this name exists.");
}

export const createClass = onCall(async (req) => {
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  await assertSchoolStaff(db, req, schoolId);
  const name = className(req.data?.name);
  await assertNameFree(db, schoolId, name);
  const ref = db.collection(`schools/${schoolId}/classes`).doc();
  const batch = db.batch();
  batch.set(ref, {
    name, nameLower: name.toLowerCase(), teachers: {}, teacherIds: [], archived: false,
    createdBy: req.auth!.uid, createdAt: FieldValue.serverTimestamp(),
  });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: "class.created", actorId: req.auth!.uid, targetId: ref.id, details: { name }, createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { classId: ref.id };
});

export const renameClass = onCall(async (req) => {
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const classId = str(req.data?.classId, "classId", 1, 128);
  await assertSchoolStaff(db, req, schoolId);
  const name = className(req.data?.name);
  const ref = db.doc(`schools/${schoolId}/classes/${classId}`);
  if (!(await ref.get()).exists) throw new HttpsError("not-found", "Class not found.");
  await assertNameFree(db, schoolId, name, classId);
  const batch = db.batch();
  batch.update(ref, { name, nameLower: name.toLowerCase() });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: "class.renamed", actorId: req.auth!.uid, targetId: classId, details: { name }, createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { name };
});

/** Adds or removes a teacher/assistant from a class. A person may be in several classes. */
export const assignTeacher = onCall(async (req) => {
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const classId = str(req.data?.classId, "classId", 1, 128);
  const uid = str(req.data?.uid, "uid", 1, 128);
  if (typeof req.data?.assigned !== "boolean") throw new HttpsError("invalid-argument", "assigned must be a boolean.");
  const assigned: boolean = req.data.assigned;
  await assertSchoolStaff(db, req, schoolId);

  const classRef = db.doc(`schools/${schoolId}/classes/${classId}`);
  const memberRef = db.doc(`schools/${schoolId}/members/${uid}`);
  const [cls, member] = await Promise.all([classRef.get(), memberRef.get()]);
  if (!cls.exists) throw new HttpsError("not-found", "Class not found.");
  const m = member.data();
  if (!m || m.status !== "active" || !CLASS_TEACHER_ROLES.includes(m.role)) {
    throw new HttpsError("failed-precondition", "Only active teachers and assistants can be assigned to a class.");
  }
  const name = `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim() || m.email || uid;
  const batch = db.batch();
  batch.update(classRef, assigned
    ? { [`teachers.${uid}`]: name, teacherIds: FieldValue.arrayUnion(uid) }
    : { [`teachers.${uid}`]: FieldValue.delete(), teacherIds: FieldValue.arrayRemove(uid) });
  batch.update(memberRef, { classIds: assigned ? FieldValue.arrayUnion(classId) : FieldValue.arrayRemove(classId) });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: assigned ? "class.teacherAssigned" : "class.teacherRemoved", actorId: req.auth!.uid, targetId: uid, details: { classId }, createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { ok: true };
});
