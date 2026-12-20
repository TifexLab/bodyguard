import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import { STAFF_ADMIN_ROLES, str } from "./common";

const MAX_CHILDREN_PER_PARENT = 10;

async function activeMember(db: Firestore, schoolId: string, uid: string) {
  const m = await db.doc(`schools/${schoolId}/members/${uid}`).get();
  return m.exists && m.data()!.status === "active" ? m.data()! : null;
}

/** An approved parent adds a child (name + class of the same school). The child waits for approval. */
export const addChild = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const firstName = str(req.data?.firstName, "firstName", 1, 60);
  const lastName = str(req.data?.lastName, "lastName", 1, 60);
  const classId = str(req.data?.classId, "classId", 1, 128);
  // Anyone with an active membership may be a parent too (a teacher with a child at the school).
  if (!(await activeMember(db, schoolId, req.auth.uid))) throw new HttpsError("permission-denied", "Only approved members can add children.");

  const cls = await db.doc(`schools/${schoolId}/classes/${classId}`).get();
  if (!cls.exists || cls.data()!.archived === true) throw new HttpsError("not-found", "Class not found.");
  const mine = await db.collection(`schools/${schoolId}/children`).where("addedBy", "==", req.auth.uid).get();
  if (mine.docs.filter((d) => d.data().status !== "rejected").length >= MAX_CHILDREN_PER_PARENT) {
    throw new HttpsError("resource-exhausted", "Too many children.");
  }
  // The same child twice (a double tap on the add button) is never intended: same name and class among this parent's children.
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  if (mine.docs.some((d) => d.data().status !== "rejected" && d.data().classId === classId
    && same(String(d.data().firstName ?? ""), firstName) && same(String(d.data().lastName ?? ""), lastName))) {
    throw new HttpsError("already-exists", "This child is already added.");
  }
  const ref = db.collection(`schools/${schoolId}/children`).doc();
  const batch = db.batch();
  batch.set(ref, {
    firstName, lastName, classId, className: cls.data()!.name, status: "pending",
    addedBy: req.auth.uid, addedAt: FieldValue.serverTimestamp(),
  });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: "child.added", actorId: req.auth.uid, targetId: ref.id, details: { classId }, createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { childId: ref.id };
});

/** Leadership, or a teacher/assistant of the child's class, may approve or reject a pending child. */
async function assertCanReview(db: Firestore, req: CallableRequest, schoolId: string, classId: string) {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  if (req.auth.token.admin === true) return;
  const m = await activeMember(db, schoolId, req.auth.uid);
  if (!m) throw new HttpsError("permission-denied", "Not allowed.");
  if (STAFF_ADMIN_ROLES.includes(m.role)) return;
  if (["teacher", "assistant"].includes(m.role) && Array.isArray(m.classIds) && m.classIds.includes(classId)) return;
  throw new HttpsError("permission-denied", "Not allowed.");
}

export const reviewChild = onCall(async (req) => {
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const childId = str(req.data?.childId, "childId", 1, 128);
  const decision = req.data?.decision;
  if (decision !== "approve" && decision !== "reject") throw new HttpsError("invalid-argument", "Bad decision.");

  const ref = db.doc(`schools/${schoolId}/children/${childId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError("not-found", "Child not found.");
  const child = snap.data()!;
  await assertCanReview(db, req, schoolId, child.classId);
  // Nobody approves their own child (the platform admin may).
  if (child.addedBy === req.auth!.uid && req.auth!.token.admin !== true) throw new HttpsError("permission-denied", "Someone else must approve your child.");
  if (child.status !== "pending") throw new HttpsError("failed-precondition", "Child is not pending.");

  const batch = db.batch();
  if (decision === "approve") {
    // First approved child creates the family (the parent is its guardian); siblings join the same family.
    const familyId = child.addedBy as string;
    const famRef = db.doc(`schools/${schoolId}/families/${familyId}`);
    const fam = (await famRef.get()).data();
    const viewerIds = [...new Set<string>([child.addedBy, ...(fam?.guardianIds ?? []), ...(fam?.memberIds ?? [])])];
    batch.set(famRef, { guardianIds: FieldValue.arrayUnion(child.addedBy), memberIds: fam?.memberIds ?? [], childIds: FieldValue.arrayUnion(childId) }, { merge: true });
    batch.update(ref, { status: "active", familyId, viewerIds, approvedBy: req.auth!.uid, approvedAt: FieldValue.serverTimestamp() });
  } else {
    batch.update(ref, { status: "rejected", approvedBy: req.auth!.uid, approvedAt: FieldValue.serverTimestamp() });
  }
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: decision === "approve" ? "child.approved" : "child.rejected", actorId: req.auth!.uid, targetId: childId, details: {}, createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { status: decision === "approve" ? "active" : "rejected" };
});

/**
 * A guardian (or the person who added a not yet approved child, or the school leadership) deletes a child for good.
 * The typed full name must match (a guard against a stray call). Everything about the child goes: the record with its name,
 * the chip number, the pickup history and its QR secrets, and the links to the family. A family left without children is deleted
 * (its members lose the link); a family with other children only loses this child (pending requests drop its name).
 * The audit log keeps only opaque ids.
 */
export const deleteChild = onCall({ timeoutSeconds: 120 }, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const uid = req.auth.uid;
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const childId = str(req.data?.childId, "childId", 1, 128);
  const confirmName = str(req.data?.confirmName, "confirmName", 1, 130);
  const base = `schools/${schoolId}`;

  const childRef = db.doc(`${base}/children/${childId}`);
  const childSnap = await childRef.get();
  if (!childSnap.exists) throw new HttpsError("not-found", "Child not found.");
  const child = childSnap.data()!;

  const admin = req.auth.token.admin === true;
  const member = await activeMember(db, schoolId, uid);
  if (!admin && !member) throw new HttpsError("permission-denied", "Not allowed.");
  const leadership = admin || STAFF_ADMIN_ROLES.includes(member?.role);
  const famRef = child.familyId ? db.doc(`${base}/families/${child.familyId}`) : null;
  const famSnap = famRef ? await famRef.get() : null;
  const fam = famSnap?.exists ? famSnap.data()! : null;
  const isGuardian = !!fam && ((fam.guardianIds ?? []) as string[]).includes(uid);
  const isOwner = !fam && child.addedBy === uid;
  if (!leadership && !isGuardian && !isOwner) throw new HttpsError("permission-denied", "Only a guardian may delete the child.");

  const fullName = `${child.firstName ?? ""} ${child.lastName ?? ""}`.trim();
  const norm = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();
  if (norm(confirmName) !== norm(fullName)) throw new HttpsError("invalid-argument", "The typed name does not match.");

  const writer = db.bulkWriter();
  const del = (ref: FirebaseFirestore.DocumentReference) => { void writer.delete(ref); };

  // Pickup history of the child, and the QR secrets of batches nobody else is in.
  const requests = await db.collection(`${base}/pickupRequests`).where("childId", "==", childId).get();
  const batchIds = new Set<string>();
  for (const r of requests.docs) { del(r.ref); if (r.data().batchId) batchIds.add(r.data().batchId as string); }
  for (const b of batchIds) {
    const others = await db.collection(`${base}/pickupRequests`).where("batchId", "==", b).get();
    if (others.docs.every((d) => d.data().childId === childId)) del(db.doc(`${base}/pickupSecrets/${b}`));
  }
  if (child.chip) del(db.doc(`${base}/chips/${child.chip}`));

  let deletedFamily = false;
  if (famRef && fam) {
    const remaining = ((fam.childIds ?? []) as string[]).filter((id) => id !== childId);
    if (remaining.length === 0) {
      deletedFamily = true;
      for (const r of (await db.collection(`${base}/familyRequests`).where("familyId", "==", famRef.id).get()).docs) del(r.ref);
      for (const c of (await db.collection("familyCodes").where("familyId", "==", famRef.id).get()).docs) if (c.data().schoolId === schoolId) del(c.ref);
    } else {
      void writer.update(famRef, { childIds: FieldValue.arrayRemove(childId) });
      for (const r of (await db.collection(`${base}/familyRequests`).where("familyId", "==", famRef.id).get()).docs) {
        void writer.update(r.ref, { childNames: FieldValue.arrayRemove(fullName) });
      }
    }
  }
  del(childRef);
  void writer.create(db.collection(`${base}/auditLog`).doc(), {
    action: "child.deleted", actorId: uid, targetId: childId, details: {}, createdAt: FieldValue.serverTimestamp(),
  });
  await writer.close();
  if (deletedFamily && famRef) await db.recursiveDelete(famRef);
  return { deleted: true, familyDeleted: deletedFamily };
});
