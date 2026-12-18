import { FieldValue, getFirestore, type DocumentData } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { STAFF_ADMIN_ROLES, str } from "./common";

const TZ = "Europe/Bratislava";

/** Milliseconds of the most recent local midnight in the school's time zone. */
export function startOfTodayMs(nowMs = Date.now()): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(nowMs));
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const sinceMidnight = (n("hour") * 60 + n("minute")) * 60 + n("second");
  return nowMs - sinceMidnight * 1000 - (nowMs % 1000);
}

/** A child counts as in the class when its chip (or the teacher) marked it present today; the mark expires at midnight on its own. */
export function isPresent(child: DocumentData | undefined, nowMs = Date.now()): boolean {
  const at = child?.presentAt;
  return !!at && typeof at.toMillis === "function" && at.toMillis() >= startOfTodayMs(nowMs);
}

/** Minutes since local midnight (school time zone). */
export function minutesOfDay(nowMs = Date.now()): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(nowMs));
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return n("hour") * 60 + n("minute");
}

export const DEFAULT_PICKUP_FROM = "14:30";
export const validTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** True while the school's "pickup from" time is switched on and has not been reached yet today. */
export function pickupTooEarly(school: DocumentData | undefined, nowMs = Date.now()): boolean {
  if (school?.settings?.pickupFromEnabled !== true) return false;
  const t = validTime(school.settings.pickupFromTime) ? school.settings.pickupFromTime : DEFAULT_PICKUP_FROM;
  return minutesOfDay(nowMs) < Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
}

export const presenceTrackingOn = (school: DocumentData | undefined) => school?.settings?.presenceTracking === true;

/** The teacher marks a child present or absent by hand (no chip, forgotten chip, child came back). */
export const setPresence = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const childId = str(req.data?.childId, "childId", 1, 128);
  if (typeof req.data?.present !== "boolean") throw new HttpsError("invalid-argument", "Invalid value.");
  const ref = db.doc(`schools/${schoolId}/children/${childId}`);
  const child = (await ref.get()).data();
  if (!child || child.status !== "active") throw new HttpsError("not-found", "Child not found.");
  if (req.auth.token.admin !== true) {
    const m = (await db.doc(`schools/${schoolId}/members/${req.auth.uid}`).get()).data();
    const ok = m && m.status === "active" && (STAFF_ADMIN_ROLES.includes(m.role)
      || (["teacher", "assistant", "classroom"].includes(m.role) && Array.isArray(m.classIds) && m.classIds.includes(child.classId)));
    if (!ok) throw new HttpsError("permission-denied", "Not allowed.");
  }
  await ref.update({ presentAt: req.data.present ? FieldValue.serverTimestamp() : FieldValue.delete() });
  await db.collection(`schools/${schoolId}/auditLog`).add({
    action: req.data.present ? "presence.markedPresent" : "presence.markedAbsent", actorId: req.auth.uid, targetId: childId, details: {}, createdAt: FieldValue.serverTimestamp(),
  });
  return { present: req.data.present };
});
