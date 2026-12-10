import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { assertSchoolStaff, str } from "./common";

const RECENT_LOGIN_MS = 10 * 60 * 1000;

/**
 * Removes everything a person has in one school: membership, class assignments, their families
 * (a family without another guardian is deleted with its children and pickup history), requests and codes.
 * Pickup requests the person made for children that stay are anonymised, not deleted (the school's log of who
 * collected a child stays). Audit entries keep only the opaque user id.
 */
export async function purgeUserFromSchool(db: Firestore, schoolId: string, uid: string) {
  const base = `schools/${schoolId}`;
  const writer = db.bulkWriter();
  const del = (ref: FirebaseFirestore.DocumentReference) => { void writer.delete(ref); };
  const upd = (ref: FirebaseFirestore.DocumentReference, data: FirebaseFirestore.UpdateData<FirebaseFirestore.DocumentData>) => { void writer.update(ref, data); };

  const member = await db.doc(`${base}/members/${uid}`).get();
  const classIds: string[] = member.data()?.classIds ?? [];
  for (const id of classIds) upd(db.doc(`${base}/classes/${id}`), { [`teachers.${uid}`]: FieldValue.delete(), teacherIds: FieldValue.arrayRemove(uid) });
  // classes can also hold the person without a matching membership entry
  for (const c of (await db.collection(`${base}/classes`).where("teacherIds", "array-contains", uid).get()).docs) {
    if (!classIds.includes(c.id)) upd(c.ref, { [`teachers.${uid}`]: FieldValue.delete(), teacherIds: FieldValue.arrayRemove(uid) });
  }

  const deletedChildren = new Set<string>();
  const deletedFamilies: string[] = [];
  const asGuardian = await db.collection(`${base}/families`).where("guardianIds", "array-contains", uid).get();
  for (const f of asGuardian.docs) {
    const fam = f.data();
    const others = (fam.guardianIds as string[]).filter((g) => g !== uid);
    const childIds: string[] = fam.childIds ?? [];
    if (others.length > 0) {
      upd(f.ref, { guardianIds: FieldValue.arrayRemove(uid) });
      del(db.doc(`${base}/families/${f.id}/people/${uid}`));
      for (const id of childIds) {
        const child = await db.doc(`${base}/children/${id}`).get();
        if (!child.exists) continue;
        upd(child.ref, { viewerIds: FieldValue.arrayRemove(uid), ...(child.data()!.addedBy === uid ? { addedBy: others[0] } : {}) });
      }
    } else {
      for (const id of childIds) { del(db.doc(`${base}/children/${id}`)); deletedChildren.add(id); }
      deletedFamilies.push(f.id);
    }
  }
  for (const f of (await db.collection(`${base}/families`).where("memberIds", "array-contains", uid).get()).docs) {
    upd(f.ref, { memberIds: FieldValue.arrayRemove(uid) });
    del(db.doc(`${base}/families/${f.id}/people/${uid}`));
    for (const id of (f.data().childIds ?? []) as string[]) upd(db.doc(`${base}/children/${id}`), { viewerIds: FieldValue.arrayRemove(uid) });
  }
  // Children the person added that never joined a family (pending or rejected).
  for (const c of (await db.collection(`${base}/children`).where("addedBy", "==", uid).get()).docs) {
    if (!deletedChildren.has(c.id) && !c.data().familyId) { del(c.ref); deletedChildren.add(c.id); }
  }

  // Pickup history: of deleted children it goes with them; the person's other requests are anonymised.
  const batchIds = new Set<string>();
  for (const r of (await db.collection(`${base}/pickupRequests`).where("viewerIds", "array-contains", uid).get()).docs) {
    const d = r.data();
    if (deletedChildren.has(d.childId)) { del(r.ref); batchIds.add(d.batchId); continue; }
    upd(r.ref, { viewerIds: FieldValue.arrayRemove(uid), ...(d.requestedBy === uid ? { requestedBy: "deleted", requesterName: "" } : {}) });
  }
  for (const r of (await db.collection(`${base}/pickupRequests`).where("requestedBy", "==", uid).get()).docs) {
    if (deletedChildren.has(r.data().childId)) { del(r.ref); batchIds.add(r.data().batchId); } else upd(r.ref, { requestedBy: "deleted", requesterName: "" });
  }
  for (const id of batchIds) if (id) del(db.doc(`${base}/pickupSecrets/${id}`));
  for (const r of (await db.collection(`${base}/familyRequests`).where("requesterId", "==", uid).get()).docs) del(r.ref);
  for (const fid of deletedFamilies) {
    for (const r of (await db.collection(`${base}/familyRequests`).where("familyId", "==", fid).get()).docs) del(r.ref);
  }
  for (const c of (await db.collection("familyCodes").where("createdBy", "==", uid).get()).docs) if (c.data().schoolId === schoolId) del(c.ref);
  for (const fid of deletedFamilies) for (const c of (await db.collection("familyCodes").where("familyId", "==", fid).get()).docs) if (c.data().schoolId === schoolId) del(c.ref);

  del(db.doc(`${base}/members/${uid}`));
  await writer.close();
  for (const fid of deletedFamilies) await db.recursiveDelete(db.doc(`${base}/families/${fid}`));
  return { children: deletedChildren.size, families: deletedFamilies.length };
}

/** Leadership (or the platform admin) removes a person from the school. Only the admin may remove a director. */
export const removeMember = onCall({ timeoutSeconds: 120 }, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const uid = str(req.data?.uid, "uid", 1, 128);
  await assertSchoolStaff(db, req, schoolId);
  if (uid === req.auth.uid) throw new HttpsError("permission-denied", "Use account deletion to remove yourself.");
  const m = (await db.doc(`schools/${schoolId}/members/${uid}`).get()).data();
  if (!m) throw new HttpsError("not-found", "Member not found.");
  if (m.role === "director" && req.auth.token.admin !== true) throw new HttpsError("permission-denied", "Only the admin can remove a director.");
  const r = await purgeUserFromSchool(db, schoolId, uid);
  if (m.role === "classroom") {
    // A class device exists only for this school: delete its sign-in and profile too.
    await db.doc(`users/${uid}`).delete();
    await getAuth().deleteUser(uid).catch(() => undefined);
  } else {
    await db.doc(`users/${uid}`).set({ schoolIds: FieldValue.arrayRemove(schoolId) }, { merge: true });
  }
  await db.collection(`schools/${schoolId}/auditLog`).add({ action: "member.removed", actorId: req.auth.uid, targetId: uid, details: { role: m.role ?? null, ...r }, createdAt: FieldValue.serverTimestamp() });
  return { removed: true, ...r };
});

/**
 * The signed-in user deletes their own account and all personal data: memberships, families and children
 * (when they are the only guardian), requests, devices, the profile and the sign-in account itself.
 * The platform admin account cannot be deleted this way.
 */
export const deleteAccount = onCall({ timeoutSeconds: 300 }, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const uid = req.auth.uid;
  if (req.auth.token.admin === true) throw new HttpsError("failed-precondition", "The admin account cannot be deleted here.");
  const authTime = Number(req.auth.token.auth_time) * 1000;
  if (!authTime || Date.now() - authTime > RECENT_LOGIN_MS) throw new HttpsError("failed-precondition", "Sign in again to delete the account.");
  const db = getFirestore();
  const profile = (await db.doc(`users/${uid}`).get()).data();
  const schoolIds = new Set<string>(profile?.schoolIds ?? []);
  const summary: Record<string, unknown> = {};
  for (const schoolId of schoolIds) {
    summary[schoolId] = await purgeUserFromSchool(db, schoolId, uid);
    await db.collection(`schools/${schoolId}/auditLog`).add({ action: "account.deleted", actorId: uid, targetId: uid, details: {}, createdAt: FieldValue.serverTimestamp() });
  }
  for (const c of (await db.collection("familyCodes").where("createdBy", "==", uid).get()).docs) await c.ref.delete();
  await db.doc(`joinAttempts/${uid}`).delete();
  await db.recursiveDelete(db.doc(`users/${uid}`));
  await getAuth().deleteUser(uid);
  return { deleted: true };
});
