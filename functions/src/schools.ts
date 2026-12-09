import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import { generateJoinCode } from "./joinCode";

const STAFF_ADMIN_ROLES = ["director", "deputy", "assistant"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function requireAdmin(req: CallableRequest) {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  if (req.auth.token.admin !== true) throw new HttpsError("permission-denied", "Admin only.");
}

function str(v: unknown, field: string, min: number, max: number): string {
  if (typeof v !== "string") throw new HttpsError("invalid-argument", `${field} must be a string.`);
  const s = v.trim();
  if (s.length < min || s.length > max) throw new HttpsError("invalid-argument", `${field} has an invalid length.`);
  return s;
}

/** Reserves a unique join code (joinCodes/{code} -> schoolId). create() fails if the code exists, so we retry. */
async function reserveJoinCode(db: Firestore, schoolId: string): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const code = generateJoinCode();
    try {
      await db.doc(`joinCodes/${code}`).create({ schoolId, createdAt: FieldValue.serverTimestamp() });
      return code;
    } catch (e) {
      if ((e as { code?: number }).code !== 6) throw e; // 6 = ALREADY_EXISTS
    }
  }
  throw new HttpsError("internal", "Could not allocate a join code.");
}

type Invite = { role: string; email: string; invitedBy: string };

/** Makes `uid` an active member with the invited role. Runs with admin rights (rules forbid client writes). */
async function applyInvite(db: Firestore, schoolId: string, uid: string, invite: Invite) {
  const batch = db.batch();
  batch.set(db.doc(`schools/${schoolId}/members/${uid}`), {
    role: invite.role,
    status: "active",
    approvedBy: invite.invitedBy,
    requestedAt: FieldValue.serverTimestamp(),
  });
  batch.set(db.doc(`users/${uid}`), { schoolIds: FieldValue.arrayUnion(schoolId) }, { merge: true });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: "member.added", actorId: invite.invitedBy, targetId: uid, details: { role: invite.role, via: "invite" },
    createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
}

export const createSchool = onCall(async (req) => {
  requireAdmin(req);
  const name = str(req.data?.name, "name", 2, 120);
  const directorEmail = str(req.data?.directorEmail, "directorEmail", 3, 200).toLowerCase();
  if (!EMAIL_RE.test(directorEmail)) throw new HttpsError("invalid-argument", "Invalid director e-mail.");

  const db = getFirestore();
  const ref = db.collection("schools").doc();
  const joinCode = await reserveJoinCode(db, ref.id);
  const adminUid = req.auth!.uid;

  await ref.set({
    name,
    status: "active",
    joinCode,
    settings: { qrTtlSeconds: 180, escalationMinutes: 3, retentionMonths: 12, photoRequiredForQr: false },
    createdBy: adminUid,
    createdAt: FieldValue.serverTimestamp(),
  });
  const invite: Invite = { role: "director", email: directorEmail, invitedBy: adminUid };
  const inviteRef = ref.collection("invites").doc();
  await inviteRef.set({ ...invite, type: "staff", status: "pending", createdAt: FieldValue.serverTimestamp() });
  await ref.collection("auditLog").doc().set({
    action: "school.created", actorId: adminUid, targetId: ref.id, details: { name, directorEmail },
    createdAt: FieldValue.serverTimestamp(),
  });

  // If the director already has a verified account, attach them right away; otherwise claimInvites does it later.
  let directorAttached = false;
  try {
    const u = await getAuth().getUserByEmail(directorEmail);
    if (u.emailVerified) {
      await applyInvite(db, ref.id, u.uid, invite);
      await inviteRef.update({ status: "accepted", acceptedBy: u.uid });
      directorAttached = true;
    }
  } catch (e) {
    if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
  }
  return { schoolId: ref.id, joinCode, directorAttached };
});

export const regenerateJoinCode = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const db = getFirestore();
  const school = await db.doc(`schools/${schoolId}`).get();
  if (!school.exists) throw new HttpsError("not-found", "School not found.");

  if (req.auth.token.admin !== true) {
    const m = await db.doc(`schools/${schoolId}/members/${req.auth.uid}`).get();
    if (!m.exists || m.data()?.status !== "active" || !STAFF_ADMIN_ROLES.includes(m.data()?.role)) {
      throw new HttpsError("permission-denied", "Not allowed.");
    }
  }
  const oldCode = school.data()!.joinCode as string;
  const joinCode = await reserveJoinCode(db, schoolId);
  const batch = db.batch();
  batch.update(school.ref, { joinCode });
  batch.delete(db.doc(`joinCodes/${oldCode}`));
  batch.set(school.ref.collection("auditLog").doc(), {
    action: "school.joinCodeRegenerated", actorId: req.auth.uid, targetId: schoolId, details: {}, createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { joinCode };
});

/** Called by a signed-in user with a verified e-mail: accepts pending staff invites addressed to that e-mail. */
export const claimInvites = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const email = req.auth.token.email?.toLowerCase();
  if (!email || req.auth.token.email_verified !== true) return { claimed: 0 };
  const db = getFirestore();
  const snap = await db.collectionGroup("invites").where("email", "==", email).get();
  let claimed = 0;
  for (const d of snap.docs) {
    const inv = d.data();
    if (inv.status !== "pending" || inv.type !== "staff") continue;
    const schoolId = d.ref.parent.parent!.id;
    await applyInvite(db, schoolId, req.auth.uid, { role: inv.role, email, invitedBy: inv.invitedBy });
    await d.ref.update({ status: "accepted", acceptedBy: req.auth.uid });
    claimed++;
  }
  return { claimed };
});
