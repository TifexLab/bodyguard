import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { STAFF_ADMIN_ROLES, str } from "./common";
import { notifyRequester } from "./notify";
import { isPresent, presenceTrackingOn } from "./presence";

/**
 * Chips and cards (125 kHz or 13.56 MHz) that a child carries. The chip only speeds up what the teacher and the gatekeeper
 * would click: one tap = the child left the class, the next tap = the child passed the gate. A chip is evidence and a
 * convenience, never the only proof of who picks the child up (that stays the parent's QR code and the gatekeeper).
 */
export const normalizeChip = (raw: unknown) => {
  const digits = String(raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
  return digits.length >= 3 && digits.length <= 20 ? digits : "";
};

async function assertMayManageChip(db: Firestore, req: { auth?: { uid: string; token: Record<string, unknown> } }, schoolId: string, classId: string) {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  if (req.auth.token.admin === true) return;
  const m = (await db.doc(`schools/${schoolId}/members/${req.auth.uid}`).get()).data();
  const leadership = m?.status === "active" && STAFF_ADMIN_ROLES.includes(m.role);
  const teacher = m?.status === "active" && m.role === "teacher" && Array.isArray(m.classIds) && m.classIds.includes(classId);
  if (!leadership && !teacher) throw new HttpsError("permission-denied", "Not allowed.");
}

/** Leadership or the child's class teacher links a chip number (typed or tapped on a keyboard-type reader) to a child. */
export const assignChip = onCall(async (req) => {
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const childId = str(req.data?.childId, "childId", 1, 128);
  const chip = normalizeChip(req.data?.chip);
  if (!chip) throw new HttpsError("invalid-argument", "Invalid chip number.");
  const childRef = db.doc(`schools/${schoolId}/children/${childId}`);
  const child = (await childRef.get()).data();
  if (!child || child.status !== "active") throw new HttpsError("not-found", "Child not found.");
  await assertMayManageChip(db, req, schoolId, child.classId);
  const chipRef = db.doc(`schools/${schoolId}/chips/${chip}`);
  await db.runTransaction(async (tx) => {
    const taken = (await tx.get(chipRef)).data();
    if (taken && taken.childId !== childId) throw new HttpsError("already-exists", "This chip belongs to another child.");
    if (child.chip && child.chip !== chip) tx.delete(db.doc(`schools/${schoolId}/chips/${child.chip}`));
    tx.set(chipRef, {
      childId, childName: `${child.firstName} ${child.lastName}`.trim(), classId: child.classId, className: child.className ?? "",
      assignedBy: req.auth!.uid, createdAt: FieldValue.serverTimestamp(),
    });
    tx.update(childRef, { chip });
    tx.set(db.collection(`schools/${schoolId}/auditLog`).doc(), { action: "chip.assigned", actorId: req.auth!.uid, targetId: childId, details: {}, createdAt: FieldValue.serverTimestamp() });
  });
  return { chip };
});

export const removeChip = onCall(async (req) => {
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const childId = str(req.data?.childId, "childId", 1, 128);
  const childRef = db.doc(`schools/${schoolId}/children/${childId}`);
  const child = (await childRef.get()).data();
  if (!child) throw new HttpsError("not-found", "Child not found.");
  await assertMayManageChip(db, req, schoolId, child.classId);
  const batch = db.batch();
  if (child.chip) batch.delete(db.doc(`schools/${schoolId}/chips/${child.chip}`));
  batch.update(childRef, { chip: FieldValue.delete() });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), { action: "chip.removed", actorId: req.auth!.uid, targetId: childId, details: {}, createdAt: FieldValue.serverTimestamp() });
  await batch.commit();
  return { removed: true };
});

export type ChipResult = "sent_to_locker" | "handed_over" | "unknown_chip" | "no_request" | "parent_not_verified" | "duplicate" | "checked_in";
const OK: ChipResult[] = ["sent_to_locker", "handed_over", "checked_in"];
export const chipLed = (r: ChipResult) => (OK.includes(r) ? "green" : "red");
// One reader serves both the class exit and the gate ("auto"): a second read of the same chip within this time is an accidental double read, not the gate.
const DUPLICATE_MS = 10_000;

/**
 * A chip was tapped on a reader. `location` is "auto" (the state decides: first tap = left the class, second tap =
 * passed the gate), "class" (only sends the child to the locker room) or "gate" (hands the child over).
 */
export async function chipCore(db: Firestore, schoolId: string, rawChip: string, actorId: string, location: string) {
  const chip = normalizeChip(rawChip);
  if (!chip) return { result: "unknown_chip" as ChipResult, children: [] as string[] };
  const chipDoc = (await db.doc(`schools/${schoolId}/chips/${chip}`).get()).data();
  if (!chipDoc) return { result: "unknown_chip" as ChipResult, children: [] };
  const school = (await db.doc(`schools/${schoolId}`).get()).data();
  const qrMode = school?.settings?.advancePickup === "qr";
  const presenceOn = presenceTrackingOn(school);
  const childRef = db.doc(`schools/${schoolId}/children/${chipDoc.childId}`);

  const out = await db.runTransaction(async (tx) => {
    const snap = await tx.get(db.collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", chipDoc.childId).where("active", "==", true));
    const childSnap = await tx.get(childRef);
    const now = Date.now();
    const live = snap.docs.filter((d) => ["scanned", "sent_to_locker"].includes(d.data().status)
      && !(d.data().advance === true && d.data().arrived !== true && d.data().advanceExpiresAt && d.data().advanceExpiresAt.toMillis() < now));
    if (live.length === 0) {
      // With presence tracking the first tap of the day (no pickup request) says "the child is in the class".
      if (!presenceOn || !childSnap.exists) return { result: "no_request" as ChipResult, requestedBy: "" };
      if (isPresent(childSnap.data(), now)) {
        const at = childSnap.data()!.presentAt.toMillis();
        return { result: (now - at < DUPLICATE_MS ? "duplicate" : "no_request") as ChipResult, requestedBy: "" };
      }
      if (location === "gate") return { result: "no_request" as ChipResult, requestedBy: "" }; // the gate reader never checks a child into the class
      tx.update(childRef, { presentAt: FieldValue.serverTimestamp() });
      tx.set(db.collection(`schools/${schoolId}/auditLog`).doc(), { action: "presence.checkedIn", actorId, targetId: chipDoc.childId, details: { chip: true }, createdAt: FieldValue.serverTimestamp() });
      return { result: "checked_in" as ChipResult, requestedBy: "" };
    }
    const d = live[0];
    const r = d.data();
    const hand = location === "gate" || (location === "auto" && r.status === "sent_to_locker");
    if (!hand && r.status !== "scanned") return { result: "duplicate" as ChipResult, requestedBy: "" }; // already in the locker room
    if (hand) {
      if (qrMode && r.advance === true && r.arrived !== true) return { result: "parent_not_verified" as ChipResult, requestedBy: "" };
      if (location === "auto" && r.status === "sent_to_locker" && r.sentToLockerAt && now - r.sentToLockerAt.toMillis() < DUPLICATE_MS) return { result: "duplicate" as ChipResult, requestedBy: "" };
      tx.update(d.ref, { status: "handed_over", active: false, teacherUnconfirmed: r.status === "scanned", handedOverBy: actorId, handedOverAt: FieldValue.serverTimestamp(), viaChip: true });
      if (childSnap.exists) tx.update(childRef, { presentAt: FieldValue.delete() }); // the child has left the school
      tx.set(db.collection(`schools/${schoolId}/auditLog`).doc(), { action: "pickup.handedOver", actorId, targetId: d.id, details: { teacherUnconfirmed: r.status === "scanned", chip: true }, createdAt: FieldValue.serverTimestamp() });
      return { result: "handed_over" as ChipResult, requestedBy: String(r.requestedBy ?? "") };
    }
    tx.update(d.ref, { status: "sent_to_locker", sentToLockerBy: actorId, sentToLockerAt: FieldValue.serverTimestamp(), viaChip: true });
    tx.set(db.collection(`schools/${schoolId}/auditLog`).doc(), { action: "pickup.sentToLocker", actorId, targetId: d.id, details: { chip: true }, createdAt: FieldValue.serverTimestamp() });
    return { result: "sent_to_locker" as ChipResult, requestedBy: "" };
  });
  if (out.result === "handed_over" && out.requestedBy) await notifyRequester(db, schoolId, out.requestedBy, String(chipDoc.childName ?? ""));
  return { result: out.result, children: [String(chipDoc.childName ?? "")] };
}
