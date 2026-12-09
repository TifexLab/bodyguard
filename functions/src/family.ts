import { FieldValue, Timestamp, getFirestore, type Firestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { STAFF_ADMIN_ROLES, str } from "./common";
import { generateJoinCode, normalizeJoinCode } from "./joinCode";
import { guardAttempts, recordFailure } from "./members";

const RELATIONS = ["mother", "father", "grandmother", "grandfather", "aunt", "uncle", "sibling", "other"];
const KINDS = ["guardian", "member"];
const MAX_GUARDIANS = 2;
const CODE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_OPEN_CODES = 10;

async function activeMember(db: Firestore, schoolId: string, uid: string) {
  const m = await db.doc(`schools/${schoolId}/members/${uid}`).get();
  return m.exists && m.data()!.status === "active" ? m.data()! : null;
}

async function loadFamily(db: Firestore, schoolId: string, familyId: string) {
  const ref = db.doc(`schools/${schoolId}/families/${familyId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError("not-found", "Family not found.");
  return { ref, data: snap.data()! };
}

async function activeChildren(db: Firestore, schoolId: string, childIds: string[]) {
  const out: { id: string; data: FirebaseFirestore.DocumentData }[] = [];
  for (const id of childIds) {
    const s = await db.doc(`schools/${schoolId}/children/${id}`).get();
    if (s.exists && s.data()!.status === "active") out.push({ id, data: s.data()! });
  }
  return out;
}

/** Everyone who may see the family's children: guardians and members. */
const viewers = (fam: FirebaseFirestore.DocumentData, extra: string[] = []) =>
  [...new Set([...(fam.guardianIds ?? []), ...(fam.memberIds ?? []), ...extra])];

/** A guardian creates a one-time code (valid 7 days) that links one more person to the family's children. */
export const createFamilyCode = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const uid = req.auth.uid;
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const familyId = str(req.data?.familyId, "familyId", 1, 128);
  const kind = req.data?.kind;
  if (typeof kind !== "string" || !KINDS.includes(kind)) throw new HttpsError("invalid-argument", "Bad kind.");
  if (!(await activeMember(db, schoolId, uid))) throw new HttpsError("permission-denied", "Not allowed.");
  const { data: fam } = await loadFamily(db, schoolId, familyId);
  if (!(fam.guardianIds ?? []).includes(uid)) throw new HttpsError("permission-denied", "Only a guardian can invite family.");
  if (kind === "guardian" && (fam.guardianIds ?? []).length >= MAX_GUARDIANS) throw new HttpsError("resource-exhausted", "The family already has two guardians.");

  const open = await db.collection("familyCodes").where("createdBy", "==", uid).get();
  const live = open.docs.filter((d) => !d.data().used && d.data().expiresAt.toMillis() > Date.now());
  if (live.length >= MAX_OPEN_CODES) throw new HttpsError("resource-exhausted", "Too many open codes.");

  const kids = await activeChildren(db, schoolId, fam.childIds ?? []);
  if (kids.length === 0) throw new HttpsError("failed-precondition", "The family has no approved child.");
  const expiresAt = Timestamp.fromMillis(Date.now() + CODE_TTL_MS);
  for (let i = 0; i < 5; i++) {
    const code = generateJoinCode();
    try {
      await db.doc(`familyCodes/${code}`).create({
        schoolId, familyId, kind, createdBy: uid, used: false, expiresAt, createdAt: FieldValue.serverTimestamp(),
        childNames: kids.map((k) => `${k.data.firstName} ${k.data.lastName}`.trim()),
      });
      await db.collection(`schools/${schoolId}/auditLog`).add({ action: "family.codeCreated", actorId: uid, targetId: familyId, details: { kind }, createdAt: FieldValue.serverTimestamp() });
      return { code, expiresAtMs: expiresAt.toMillis() };
    } catch (e) {
      if ((e as { code?: number }).code !== 6) throw e; // 6 = ALREADY_EXISTS: pick another code
    }
  }
  throw new HttpsError("internal", "Could not create a code.");
});

/** The creator withdraws an unused code. */
export const revokeFamilyCode = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const code = normalizeJoinCode(str(req.data?.code, "code", 1, 40));
  const ref = code ? db.doc(`familyCodes/${code}`) : null;
  const snap = ref ? await ref.get() : null;
  if (!ref || !snap?.exists || snap.data()!.createdBy !== req.auth.uid) throw new HttpsError("not-found", "Code not found.");
  await ref.delete();
  return { revoked: true };
});

/**
 * A school member enters a family code. This only creates a request; a teacher of one of the children's classes
 * (or the leadership) must approve it. The code is single-use. The family status comes from the profile.
 */
export const claimFamilyCode = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const uid = req.auth.uid;
  await guardAttempts(db, uid);
  const normalized = normalizeJoinCode(str(req.data?.code, "code", 1, 40));
  const codeRef = normalized ? db.doc(`familyCodes/${normalized}`) : null;
  const codeSnap = codeRef ? await codeRef.get() : null;
  const c = codeSnap?.exists ? codeSnap.data()! : null;
  if (!codeRef || !c || c.used || c.expiresAt.toMillis() <= Date.now()) {
    await recordFailure(db, uid);
    throw new HttpsError("not-found", "Unknown family code."); // same answer for every failure
  }
  const { schoolId, familyId, kind } = c as { schoolId: string; familyId: string; kind: string };
  if (!(await activeMember(db, schoolId, uid))) throw new HttpsError("failed-precondition", "Join the school first.");
  if (c.createdBy === uid) throw new HttpsError("invalid-argument", "This is your own code.");
  const { data: fam } = await loadFamily(db, schoolId, familyId);
  if (viewers(fam).includes(uid)) throw new HttpsError("already-exists", "You are already in this family.");
  const profile = (await db.doc(`users/${uid}`).get()).data() ?? {};
  if (typeof profile.relation !== "string" || !RELATIONS.includes(profile.relation)) throw new HttpsError("failed-precondition", "Set your family status in the profile first.");

  const reqs = db.collection(`schools/${schoolId}/familyRequests`);
  const mine = await reqs.where("requesterId", "==", uid).get();
  if (mine.docs.some((d) => d.data().familyId === familyId && d.data().status === "pending")) throw new HttpsError("already-exists", "A request is already waiting.");
  if (kind === "guardian") {
    const pendingG = (await reqs.where("familyId", "==", familyId).get()).docs.filter((d) => d.data().status === "pending" && d.data().kind === "guardian").length;
    if ((fam.guardianIds ?? []).length + pendingG >= MAX_GUARDIANS) throw new HttpsError("resource-exhausted", "The family already has two guardians.");
  }

  const kids = await activeChildren(db, schoolId, fam.childIds ?? []);
  const classIds = [...new Set(kids.map((k) => k.data.classId as string))];
  const reviewerIds = new Set<string>();
  for (const cid of classIds) {
    const cls = (await db.doc(`schools/${schoolId}/classes/${cid}`).get()).data();
    for (const t of cls?.teacherIds ?? []) reviewerIds.add(t);
  }
  const batch = db.batch();
  const ref = reqs.doc();
  batch.set(ref, {
    familyId, kind, relation: profile.relation, requesterId: uid,
    requesterName: `${profile.firstName ?? ""} ${profile.lastName ?? ""}`.trim() || (req.auth.token.email as string) || uid,
    childNames: kids.map((k) => `${k.data.firstName} ${k.data.lastName}`.trim()),
    classNames: [...new Set(kids.map((k) => k.data.className as string))], classIds, reviewerIds: [...reviewerIds],
    status: "pending", codeCreatedBy: c.createdBy, createdAt: FieldValue.serverTimestamp(),
  });
  batch.update(codeRef, { used: true, usedBy: uid, usedAt: FieldValue.serverTimestamp() });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), { action: "family.requested", actorId: uid, targetId: ref.id, details: { kind }, createdAt: FieldValue.serverTimestamp() });
  await batch.commit();
  return { schoolId, requestId: ref.id, status: "pending" };
});

/** A teacher/assistant of one of the family's classes, or the leadership, approves or rejects a family request. */
export const reviewFamilyRequest = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const uid = req.auth.uid;
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const requestId = str(req.data?.requestId, "requestId", 1, 128);
  const decision = req.data?.decision;
  if (decision !== "approve" && decision !== "reject") throw new HttpsError("invalid-argument", "Bad decision.");
  const ref = db.doc(`schools/${schoolId}/familyRequests/${requestId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError("not-found", "Request not found.");
  const r = snap.data()!;

  if (req.auth.token.admin !== true) {
    const m = await activeMember(db, schoolId, uid);
    const allowed = !!m && (STAFF_ADMIN_ROLES.includes(m.role)
      || (["teacher", "assistant"].includes(m.role) && Array.isArray(m.classIds) && (r.classIds as string[]).some((c) => m.classIds.includes(c))));
    if (!allowed) throw new HttpsError("permission-denied", "Not allowed.");
    if (r.requesterId === uid) throw new HttpsError("permission-denied", "Someone else must approve this.");
  }
  if (r.status !== "pending") throw new HttpsError("failed-precondition", "Request is not pending.");

  const batch = db.batch();
  if (decision === "approve") {
    const { ref: famRef, data: fam } = await loadFamily(db, schoolId, r.familyId);
    if (r.kind === "guardian" && (fam.guardianIds ?? []).length >= MAX_GUARDIANS) throw new HttpsError("resource-exhausted", "The family already has two guardians.");
    batch.update(famRef, r.kind === "guardian" ? { guardianIds: FieldValue.arrayUnion(r.requesterId) } : { memberIds: FieldValue.arrayUnion(r.requesterId) });
    batch.set(db.doc(`schools/${schoolId}/families/${r.familyId}/people/${r.requesterId}`), {
      name: r.requesterName, relation: r.relation, kind: r.kind, approvedBy: uid, approvedAt: FieldValue.serverTimestamp(),
    });
    for (const id of fam.childIds ?? []) batch.update(db.doc(`schools/${schoolId}/children/${id}`), { viewerIds: FieldValue.arrayUnion(r.requesterId) });
  }
  batch.update(ref, { status: decision === "approve" ? "approved" : "rejected", reviewedBy: uid, reviewedAt: FieldValue.serverTimestamp() });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: decision === "approve" ? "family.approved" : "family.rejected", actorId: uid, targetId: requestId, details: { kind: r.kind }, createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { status: decision === "approve" ? "approved" : "rejected" };
});

/** A guardian removes a family member; removing a guardian is for the leadership (or the platform admin) only. */
export const removeFamilyMember = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const uid = req.auth.uid;
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const familyId = str(req.data?.familyId, "familyId", 1, 128);
  const target = str(req.data?.uid, "uid", 1, 128);
  const { ref, data: fam } = await loadFamily(db, schoolId, familyId);
  const isGuardianTarget = (fam.guardianIds ?? []).includes(target);
  const isMemberTarget = (fam.memberIds ?? []).includes(target);
  if (!isGuardianTarget && !isMemberTarget) throw new HttpsError("not-found", "Person not found in this family.");
  const leadership = req.auth.token.admin === true || STAFF_ADMIN_ROLES.includes((await activeMember(db, schoolId, uid))?.role);
  if (isGuardianTarget) {
    if (!leadership) throw new HttpsError("permission-denied", "Only the school leadership removes a guardian.");
    if ((fam.guardianIds ?? []).length <= 1) throw new HttpsError("failed-precondition", "A family needs a guardian.");
  } else if (!leadership && !(fam.guardianIds ?? []).includes(uid)) {
    throw new HttpsError("permission-denied", "Not allowed.");
  }
  const batch = db.batch();
  batch.update(ref, { guardianIds: FieldValue.arrayRemove(target), memberIds: FieldValue.arrayRemove(target) });
  batch.delete(db.doc(`schools/${schoolId}/families/${familyId}/people/${target}`));
  for (const id of fam.childIds ?? []) batch.update(db.doc(`schools/${schoolId}/children/${id}`), { viewerIds: FieldValue.arrayRemove(target) });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), { action: "family.removed", actorId: uid, targetId: target, details: { familyId }, createdAt: FieldValue.serverTimestamp() });
  await batch.commit();
  return { removed: true };
});
