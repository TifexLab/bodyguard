import { createHash, randomBytes } from "node:crypto";
import { FieldValue, Timestamp, getFirestore, type Firestore } from "firebase-admin/firestore";
import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import { STAFF_ADMIN_ROLES, assertSchoolStaff, str } from "./common";
import { limit } from "./limits";
import { notifyClassTeachers, notifyRequester } from "./notify";
import { isPresent, pickupTooEarly, presenceTrackingOn, validTime } from "./presence";

const RELATIONS = ["mother", "father", "grandmother", "grandfather", "aunt", "uncle", "sibling", "other"];
const DEFAULT_QR_TTL_SECONDS = 180;
const MAX_CHILDREN_PER_QR = 10;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

async function activeMember(db: Firestore, schoolId: string, uid: string) {
  const m = await db.doc(`schools/${schoolId}/members/${uid}`).get();
  return m.exists && m.data()!.status === "active" ? m.data()! : null;
}

/** May pick up a child: the parent who added it, or a guardian or member of its family. */
async function isGuardian(db: Firestore, schoolId: string, child: FirebaseFirestore.DocumentData, uid: string) {
  if (child.addedBy === uid) return true;
  if (!child.familyId) return false;
  const fam = (await db.doc(`schools/${schoolId}/families/${child.familyId}`).get()).data();
  return [...(fam?.guardianIds ?? []), ...(fam?.memberIds ?? [])].includes(uid);
}

/**
 * A guardian asks to pick up one or more own children. Creates one request per child with a single-use,
 * short-lived code (shown as a QR). Only a hash of the secret is stored, in a server-only document.
 */
export const createPickup = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const uid = req.auth.uid;
  await limit(db, "createPickup", uid, 20, 10 * 60_000);
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const childIds: unknown = req.data?.childIds;
  if (!Array.isArray(childIds) || childIds.length < 1 || childIds.length > MAX_CHILDREN_PER_QR || childIds.some((c) => typeof c !== "string" || !c)) {
    throw new HttpsError("invalid-argument", "Invalid children.");
  }
  const me = await activeMember(db, schoolId, uid);
  if (!me) throw new HttpsError("permission-denied", "Not allowed.");
  const school = (await db.doc(`schools/${schoolId}`).get()).data();
  if (pickupTooEarly(school)) throw new HttpsError("failed-precondition", "too_early");
  const ttl = Number(school?.settings?.qrTtlSeconds) || DEFAULT_QR_TTL_SECONDS;
  const requester = (await db.doc(`users/${uid}`).get()).data() ?? {};
  // The family status (mother, father, ...) comes from the account's profile, never from the request.
  const relation = requester.relation;
  const requesterName = `${requester.firstName ?? ""} ${requester.lastName ?? ""}`.trim() || (req.auth.token.email as string) || uid;

  const now = Date.now();
  const children = [];
  for (const id of new Set(childIds as string[])) {
    const snap = await db.doc(`schools/${schoolId}/children/${id}`).get();
    const child = snap.data();
    if (!child || child.status !== "active" || !(await isGuardian(db, schoolId, child, uid))) throw new HttpsError("permission-denied", "Not allowed.");
    // With presence tracking a child can be requested only while it is checked in to the collection class.
    if (presenceTrackingOn(school) && !isPresent(child)) throw new HttpsError("failed-precondition", "child_not_present");
    // One live request per child: a still-valid unscanned QR or an unfinished pickup blocks a new one.
    const open = await db.collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", id).where("status", "in", ["created", "scanned", "sent_to_locker"]).get();
    const blocking = open.docs.find((d) => d.data().status !== "created" || d.data().tokenExpiresAt.toMillis() > now);
    if (blocking) throw new HttpsError("already-exists", "This child already has an active pickup request.");
    children.push({ id, child });
  }

  if (typeof relation !== "string" || !RELATIONS.includes(relation)) throw new HttpsError("failed-precondition", "Set your family status in the profile first.");

  const batchId = db.collection("_").doc().id;
  const secret = randomBytes(24).toString("base64url");
  const expiresAt = Timestamp.fromMillis(now + ttl * 1000);
  const batch = db.batch();
  for (const { id, child } of children) {
    batch.set(db.collection(`schools/${schoolId}/pickupRequests`).doc(), {
      childId: id, childName: `${child.firstName} ${child.lastName}`.trim(), classId: child.classId, className: child.className ?? "",
      familyId: child.familyId ?? null, viewerIds: [...new Set<string>([uid, ...(child.viewerIds ?? [])])], batchId, requestedBy: uid, requesterName, relation,
      status: "created", active: false, tokenExpiresAt: expiresAt, requestedAt: FieldValue.serverTimestamp(),
    });
  }
  batch.set(db.doc(`schools/${schoolId}/pickupSecrets/${batchId}`), { tokenHash: sha256(secret), expiresAt, used: false });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: "pickup.requested", actorId: uid, targetId: batchId, details: { children: children.length, relation }, createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { batchId, code: `bg1.${schoolId}.${batchId}.${secret}`, expiresAtMs: expiresAt.toMillis() };
});

/** The requester withdraws a QR that has not been scanned yet. */
export const cancelPickup = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const batchId = str(req.data?.batchId, "batchId", 1, 128);
  const reqs = await db.collection(`schools/${schoolId}/pickupRequests`).where("batchId", "==", batchId).get();
  // A QR that was not scanned yet, or an advance pickup whose parent has not arrived at the gate.
  const mine = reqs.docs.filter((d) => d.data().requestedBy === req.auth!.uid
    && (d.data().status === "created" || (d.data().advance === true && d.data().arrived !== true && ["scanned", "sent_to_locker"].includes(d.data().status))));
  if (mine.length === 0) throw new HttpsError("failed-precondition", "Nothing to cancel.");
  const batch = db.batch();
  for (const d of mine) batch.update(d.ref, { status: "cancelled", active: false });
  const secretRef = db.doc(`schools/${schoolId}/pickupSecrets/${batchId}`);
  if ((await secretRef.get()).exists) batch.update(secretRef, { used: true });
  await batch.commit();
  return { cancelled: mine.length };
});

/**
 * Scan of a parent's QR (a reader, a keyboard-wedge scanner or a tablet): every request of the batch becomes
 * "scanned" and visible to the class teachers and the gate. Allowed for the gate, the leadership and teachers.
 */
/** Splits a scanned code `bg1.<schoolId>.<batchId>.<secret>`; anything else is an unknown code. */
export function parseScanCode(raw: string) {
  const parts = raw.trim().split(".");
  if (parts.length !== 4 || parts[0] !== "bg1" || parts.some((p) => !p)) throw new HttpsError("invalid-argument", "Unknown code.");
  return { schoolId: parts[1], batchId: parts[2], secret: parts[3] };
}

/**
 * Opens the pickup request(s) behind a scanned code (single use, must not be expired) and notifies the class teachers.
 * Shared by the signed-in scan and the reader devices; `actorId` is the user or `reader:<id>`.
 */
export async function scanCore(db: Firestore, schoolId: string, batchId: string, secret: string, actorId: string) {
  await sweepExpiredAdvance(db, schoolId);
  const secretRef = db.doc(`schools/${schoolId}/pickupSecrets/${batchId}`);
  const scanned = await db.runTransaction(async (tx) => {
    const sec = (await tx.get(secretRef)).data();
    if (!sec || sec.tokenHash !== sha256(secret)) throw new HttpsError("not-found", "Unknown code.");
    if (sec.used) throw new HttpsError("failed-precondition", "This code was already used.");
    if (sec.expiresAt.toMillis() < Date.now()) throw new HttpsError("deadline-exceeded", "This code has expired.");
    const reqs = await tx.get(db.collection(`schools/${schoolId}/pickupRequests`).where("batchId", "==", batchId));
    const open = reqs.docs.filter((d) => d.data().status === "created");
    // Advance pickup: the request is already with the teacher; the scan only confirms that the parent is at the gate.
    const arriving = reqs.docs.filter((d) => d.data().advance === true && d.data().active === true && d.data().arrived !== true && ["scanned", "sent_to_locker"].includes(d.data().status));
    if (open.length === 0 && arriving.length === 0) throw new HttpsError("failed-precondition", "This code was already used.");
    for (const d of open) {
      tx.update(d.ref, { status: "scanned", active: true, scannedAt: FieldValue.serverTimestamp(), scannedBy: actorId });
    }
    for (const d of arriving) tx.update(d.ref, { arrived: true, arrivedAt: FieldValue.serverTimestamp(), arrivedBy: actorId });
    tx.update(secretRef, { used: true });
    tx.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
      action: arriving.length > 0 && open.length === 0 ? "pickup.arrived" : "pickup.scanned", actorId: actorId, targetId: batchId, details: { children: open.length + arriving.length }, createdAt: FieldValue.serverTimestamp(),
    });
    return {
      children: [...open, ...arriving].map((d) => d.data().childName as string),
      classes: [...new Set([...open, ...arriving].map((d) => d.data().className as string))],
      items: open.map((d) => ({ childName: d.data().childName as string, className: d.data().className as string, classId: d.data().classId as string, relation: d.data().relation as string, requesterName: (d.data().requesterName as string) ?? "" })),
    };
  });
  // Push to the class teachers' devices; a failure here never affects the scan itself.
  const notified = scanned.items.length > 0 ? await notifyClassTeachers(db, schoolId, scanned.items).catch(() => ({ users: 0, devices: 0 })) : { users: 0, devices: 0 };
  await db.collection(`schools/${schoolId}/auditLog`).add({ action: "pickup.notified", actorId: actorId, targetId: batchId, details: notified, createdAt: FieldValue.serverTimestamp() });
  return { children: scanned.children, classes: scanned.classes };
}

export const scanPickup = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  await limit(db, "scanPickup", req.auth.uid, 60, 60_000);
  const { schoolId, batchId, secret } = parseScanCode(str(req.data?.code, "code", 10, 400));
  const m = await activeMember(db, schoolId, req.auth.uid);
  const isAdmin = req.auth.token.admin === true;
  if (!isAdmin && !(m && ["gate", "teacher", ...STAFF_ADMIN_ROLES].includes(m.role))) throw new HttpsError("permission-denied", "Not allowed.");
  return scanCore(db, schoolId, batchId, secret, req.auth.uid);
});

async function loadRequest(db: Firestore, req: CallableRequest) {
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const requestId = str(req.data?.requestId, "requestId", 1, 128);
  const ref = db.doc(`schools/${schoolId}/pickupRequests/${requestId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError("not-found", "Request not found.");
  return { schoolId, requestId, ref, data: snap.data()! };
}

/** The class teacher (or leadership) confirms that the child was sent to the cloakroom. */
export const markSentToLocker = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const { schoolId, requestId, ref, data } = await loadRequest(db, req);
  if (req.auth.token.admin !== true) {
    const m = await activeMember(db, schoolId, req.auth.uid);
    const ok = m && (STAFF_ADMIN_ROLES.includes(m.role) || (["teacher", "classroom"].includes(m.role) && Array.isArray(m.classIds) && m.classIds.includes(data.classId)));
    if (!ok) throw new HttpsError("permission-denied", "Not allowed.");
  }
  if (data.status !== "scanned") throw new HttpsError("failed-precondition", "Request is not waiting for the teacher.");
  const batch = db.batch();
  batch.update(ref, { status: "sent_to_locker", sentToLockerBy: req.auth.uid, sentToLockerAt: FieldValue.serverTimestamp() });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: "pickup.sentToLocker", actorId: req.auth.uid, targetId: requestId, details: {}, createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { status: "sent_to_locker" };
});

/** The gate confirms the child was handed over. Works even if the teacher did not confirm (flagged in the record). */
/** The teacher takes a child back into the class after "sent to the locker room" (before the gate handed it over). */
export const returnToClass = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const { schoolId, requestId, ref, data } = await loadRequest(db, req);
  if (req.auth.token.admin !== true) {
    const m = await activeMember(db, schoolId, req.auth.uid);
    const ok = m && (STAFF_ADMIN_ROLES.includes(m.role) || (["teacher", "classroom"].includes(m.role) && Array.isArray(m.classIds) && m.classIds.includes(data.classId)));
    if (!ok) throw new HttpsError("permission-denied", "Not allowed.");
  }
  await db.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data();
    const schoolDoc = (await tx.get(db.doc(`schools/${schoolId}`))).data();
    // Only while the child is in the locker room: once the gate has handed it over there is nothing to take back.
    if (!cur || cur.status !== "sent_to_locker" || cur.active !== true) throw new HttpsError("failed-precondition", "The child is not in the locker room.");
    // The request waits again, with a fresh time (the original scan time is kept for the record).
    tx.update(ref, { status: "scanned", scannedAt: FieldValue.serverTimestamp(), firstScannedAt: cur.firstScannedAt ?? cur.scannedAt ?? null, sentToLockerAt: FieldValue.delete(), sentToLockerBy: FieldValue.delete(), returnedToClassAt: FieldValue.serverTimestamp(), returnedToClassBy: req.auth!.uid });
    // Back in the class means present again (when presence tracking is on).
    if (presenceTrackingOn(schoolDoc)) tx.update(db.doc(`schools/${schoolId}/children/${cur.childId}`), { presentAt: FieldValue.serverTimestamp() });
    tx.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
      action: "pickup.returnedToClass", actorId: req.auth!.uid, targetId: requestId, details: {}, createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { status: "scanned" };
});

/** The gate takes a child back after "handed over" (a mistake), as long as the parent has not confirmed receiving it. */
export const returnToGate = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const { schoolId, requestId, ref } = await loadRequest(db, req);
  if (req.auth.token.admin !== true) {
    const m = await activeMember(db, schoolId, req.auth.uid);
    if (!m || !["gate", ...STAFF_ADMIN_ROLES].includes(m.role)) throw new HttpsError("permission-denied", "Not allowed.");
  }
  await db.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data();
    if (!cur || cur.status !== "handed_over") throw new HttpsError("failed-precondition", "The child was not handed over.");
    if (cur.receivedConfirmedAt) throw new HttpsError("failed-precondition", "The parent has already confirmed receiving the child.");
    tx.update(ref, {
      status: cur.teacherUnconfirmed === true ? "scanned" : "sent_to_locker", active: true, teacherUnconfirmed: FieldValue.delete(),
      handedOverAt: FieldValue.delete(), handedOverBy: FieldValue.delete(), returnedToGateAt: FieldValue.serverTimestamp(), returnedToGateBy: req.auth!.uid,
    });
    tx.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
      action: "pickup.returnedToGate", actorId: req.auth!.uid, targetId: requestId, details: {}, createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { status: "returned" };
});

export const confirmHandover = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const { schoolId, requestId, ref, data } = await loadRequest(db, req);
  if (req.auth.token.admin !== true) {
    const m = await activeMember(db, schoolId, req.auth.uid);
    if (!m || !["gate", ...STAFF_ADMIN_ROLES].includes(m.role)) throw new HttpsError("permission-denied", "Not allowed.");
  }
  if (data.status !== "scanned" && data.status !== "sent_to_locker") throw new HttpsError("failed-precondition", "Request is not active.");
  // Two-step advance pickup: the parent's QR must have been scanned at the gate first.
  if (data.advance === true && data.arrived !== true) {
    const mode = (await db.doc(`schools/${schoolId}`).get()).data()?.settings?.advancePickup;
    if (mode === "qr") throw new HttpsError("failed-precondition", "The parent has not been verified at the gate yet.");
  }
  const batch = db.batch();
  batch.update(ref, {
    status: "handed_over", active: false, teacherUnconfirmed: data.status === "scanned",
    handedOverBy: req.auth.uid, handedOverAt: FieldValue.serverTimestamp(),
  });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: "pickup.handedOver", actorId: req.auth.uid, targetId: requestId, details: { teacherUnconfirmed: data.status === "scanned" }, createdAt: FieldValue.serverTimestamp(),
  });
  // The child has left the school: it is no longer present.
  const childRef = db.doc(`schools/${schoolId}/children/${data.childId}`);
  if ((await childRef.get()).exists) batch.update(childRef, { presentAt: FieldValue.delete() });
  await batch.commit();
  // Tell the person who asked for the pickup that the child is outside (best effort, never fails the handover).
  if (typeof data.requestedBy === "string") await notifyRequester(db, schoolId, data.requestedBy, String(data.childName ?? ""));
  return { status: "handed_over" };
});

/** The parent confirms that the child is with them after the gate marked it as passed. Only the requester, only after hand-over. */
export const confirmReceived = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const { schoolId, requestId, ref, data } = await loadRequest(db, req);
  if (data.requestedBy !== req.auth.uid) throw new HttpsError("permission-denied", "Not allowed.");
  if (data.status !== "handed_over") throw new HttpsError("failed-precondition", "The child has not passed the gate yet.");
  if (data.receivedConfirmedAt) return { status: "already" };
  const batch = db.batch();
  batch.update(ref, { receivedConfirmedAt: FieldValue.serverTimestamp(), receivedConfirmedBy: req.auth.uid });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: "pickup.receivedConfirmed", actorId: req.auth.uid, targetId: requestId, details: {}, createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { status: "confirmed" };
});

// ---------------------------------------------------------------------------------------------------------------
// Advance pickup: the parent announces the pickup while still on the way. The request goes to the teacher at once;
// at the gate the parent either shows a QR ("qr", two steps) or the gatekeeper checks the parent in person ("gate").
// ---------------------------------------------------------------------------------------------------------------
const ADVANCE_MODES = ["off", "gate", "qr"];
const DEFAULT_ADVANCE_MINUTES = 30;

async function advanceSettings(db: Firestore, schoolId: string) {
  const st = (await db.doc(`schools/${schoolId}`).get()).data()?.settings ?? {};
  const mode = ADVANCE_MODES.includes(st.advancePickup) ? (st.advancePickup as string) : "off";
  return { mode, minutes: Number(st.advanceMinutes) || DEFAULT_ADVANCE_MINUTES };
}

/** Cancels advance requests whose parent did not arrive in time (there is no scheduler; every pickup call sweeps). */
export async function sweepExpiredAdvance(db: Firestore, schoolId: string) {
  try {
    const now = Date.now();
    const snap = await db.collection(`schools/${schoolId}/pickupRequests`).where("advance", "==", true).where("active", "==", true).get();
    const stale = snap.docs.filter((d) => d.data().arrived !== true && d.data().advanceExpiresAt && d.data().advanceExpiresAt.toMillis() < now);
    if (stale.length === 0) return;
    const batch = db.batch();
    for (const d of stale) batch.update(d.ref, { status: "cancelled", active: false, expired: true });
    await batch.commit();
  } catch (err) {
    console.error("advance sweep failed", err);
  }
}

/** Leadership switches the advance pickup off, to one step (gatekeeper checks the parent) or to two steps (QR at the gate). */
export const updatePickupSettings = onCall(async (req) => {
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  await assertSchoolStaff(db, req, schoolId);
  const mode = req.data?.advancePickup;
  const minutes = Number(req.data?.advanceMinutes);
  if (!ADVANCE_MODES.includes(mode) || !Number.isInteger(minutes) || minutes < 5 || minutes > 120) throw new HttpsError("invalid-argument", "Invalid settings.");
  const update: Record<string, unknown> = { "settings.advancePickup": mode, "settings.advanceMinutes": minutes };
  if (req.data?.presenceTracking !== undefined) {
    if (typeof req.data.presenceTracking !== "boolean") throw new HttpsError("invalid-argument", "Invalid settings.");
    update["settings.presenceTracking"] = req.data.presenceTracking;
  }
  if (req.data?.pickupFromEnabled !== undefined) {
    if (typeof req.data.pickupFromEnabled !== "boolean") throw new HttpsError("invalid-argument", "Invalid settings.");
    update["settings.pickupFromEnabled"] = req.data.pickupFromEnabled;
  }
  if (req.data?.pickupFromTime !== undefined) {
    if (!validTime(req.data.pickupFromTime)) throw new HttpsError("invalid-argument", "Invalid settings.");
    update["settings.pickupFromTime"] = req.data.pickupFromTime;
  }
  await db.doc(`schools/${schoolId}`).update(update);
  await db.collection(`schools/${schoolId}/auditLog`).add({
    action: "school.pickupSettings", actorId: req.auth!.uid, targetId: schoolId, details: { advancePickup: mode, advanceMinutes: minutes, presenceTracking: req.data?.presenceTracking ?? null }, createdAt: FieldValue.serverTimestamp(),
  });
  return { advancePickup: mode, advanceMinutes: minutes };
});

/** A guardian announces the pickup of own children before arriving. The teacher sees it immediately. */
export const announcePickup = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const uid = req.auth.uid;
  await limit(db, "announcePickup", uid, 20, 10 * 60_000);
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const childIds: unknown = req.data?.childIds;
  if (!Array.isArray(childIds) || childIds.length < 1 || childIds.length > MAX_CHILDREN_PER_QR || childIds.some((c) => typeof c !== "string" || !c)) throw new HttpsError("invalid-argument", "Invalid children.");
  if (!(await activeMember(db, schoolId, uid))) throw new HttpsError("permission-denied", "Not allowed.");
  const { mode, minutes } = await advanceSettings(db, schoolId);
  if (mode === "off") throw new HttpsError("failed-precondition", "Advance pickup is not enabled in this school.");
  const schoolData = (await db.doc(`schools/${schoolId}`).get()).data();
  if (pickupTooEarly(schoolData)) throw new HttpsError("failed-precondition", "too_early");
  const presenceOn = presenceTrackingOn(schoolData);
  await sweepExpiredAdvance(db, schoolId);
  const requester = (await db.doc(`users/${uid}`).get()).data() ?? {};
  const relation = requester.relation;
  const requesterName = `${requester.firstName ?? ""} ${requester.lastName ?? ""}`.trim() || (req.auth.token.email as string) || uid;

  const now = Date.now();
  const children = [];
  for (const id of new Set(childIds as string[])) {
    const child = (await db.doc(`schools/${schoolId}/children/${id}`).get()).data();
    if (!child || child.status !== "active" || !(await isGuardian(db, schoolId, child, uid))) throw new HttpsError("permission-denied", "Not allowed.");
    if (presenceOn && !isPresent(child)) throw new HttpsError("failed-precondition", "child_not_present");
    const open = await db.collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", id).where("status", "in", ["created", "scanned", "sent_to_locker"]).get();
    if (open.docs.some((d) => d.data().status !== "created" || d.data().tokenExpiresAt.toMillis() > now)) throw new HttpsError("already-exists", "This child already has an active pickup request.");
    children.push({ id, child });
  }

  if (typeof relation !== "string" || !RELATIONS.includes(relation)) throw new HttpsError("failed-precondition", "Set your family status in the profile first.");

  const batchId = db.collection("_").doc().id;
  const expiresAt = Timestamp.fromMillis(now + minutes * 60_000);
  const batch = db.batch();
  for (const { id, child } of children) {
    batch.set(db.collection(`schools/${schoolId}/pickupRequests`).doc(), {
      childId: id, childName: `${child.firstName} ${child.lastName}`.trim(), classId: child.classId, className: child.className ?? "",
      familyId: child.familyId ?? null, viewerIds: [...new Set<string>([uid, ...(child.viewerIds ?? [])])], batchId, requestedBy: uid, requesterName, relation,
      status: "scanned", active: true, advance: true, arrived: false, advanceExpiresAt: expiresAt,
      requestedAt: FieldValue.serverTimestamp(), scannedAt: FieldValue.serverTimestamp(), scannedBy: uid,
    });
  }
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), {
    action: "pickup.announced", actorId: uid, targetId: batchId, details: { children: children.length, relation, mode }, createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  const items = children.map(({ child }) => ({ childName: `${child.firstName} ${child.lastName}`.trim(), className: (child.className as string) ?? "", classId: child.classId as string, relation, requesterName }));
  await notifyClassTeachers(db, schoolId, items).catch(() => undefined);
  return { batchId, mode, expiresAtMs: expiresAt.toMillis() };
});

/**
 * "I am at the gate": one step marks the parent as arrived (the gatekeeper then checks the parent in person);
 * two steps return a short-lived single-use QR code that the gate reader scans.
 */
export const arrivePickup = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const uid = req.auth.uid;
  await limit(db, "arrivePickup", uid, 20, 10 * 60_000);
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const batchId = str(req.data?.batchId, "batchId", 1, 128);
  await sweepExpiredAdvance(db, schoolId);
  const reqs = await db.collection(`schools/${schoolId}/pickupRequests`).where("batchId", "==", batchId).get();
  const mine = reqs.docs.filter((d) => d.data().requestedBy === uid && d.data().advance === true && d.data().arrived !== true && d.data().active === true);
  if (mine.length === 0) throw new HttpsError("failed-precondition", "Nothing to confirm.");
  const { mode } = await advanceSettings(db, schoolId);
  if (mode === "gate") {
    const batch = db.batch();
    for (const d of mine) batch.update(d.ref, { arrived: true, arrivedAt: FieldValue.serverTimestamp(), arrivedBy: uid });
    batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), { action: "pickup.arrived", actorId: uid, targetId: batchId, details: { children: mine.length, mode }, createdAt: FieldValue.serverTimestamp() });
    await batch.commit();
    return { mode: "gate" as const };
  }
  if (mode !== "qr") throw new HttpsError("failed-precondition", "Advance pickup is not enabled in this school.");
  const ttl = Number((await db.doc(`schools/${schoolId}`).get()).data()?.settings?.qrTtlSeconds) || DEFAULT_QR_TTL_SECONDS;
  const secret = randomBytes(24).toString("base64url");
  const expiresAt = Timestamp.fromMillis(Date.now() + ttl * 1000);
  await db.doc(`schools/${schoolId}/pickupSecrets/${batchId}`).set({ tokenHash: sha256(secret), expiresAt, used: false, advance: true });
  // The gate screen shows "parent is showing the QR" (orange) until the code is scanned.
  const arriving = db.batch();
  for (const d of mine) arriving.update(d.ref, { arriving: true, arrivingAt: FieldValue.serverTimestamp() });
  await arriving.commit();
  return { mode: "qr" as const, batchId, code: `bg1.${schoolId}.${batchId}.${secret}`, expiresAtMs: expiresAt.toMillis() };
});
