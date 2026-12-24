import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { FieldValue, Timestamp, getFirestore, type Firestore } from "firebase-admin/firestore";
import { HttpsError, onCall, onRequest } from "firebase-functions/v2/https";
import { assertSchoolStaff, str } from "./common";
import { parseScanCode, scanCore } from "./pickup";
import { chipCore, chipLed } from "./chips";
import { hit, stillAllowed } from "./limits";

/**
 * QR reader devices (ESP32 + scanner at the entrance). A reader has an API key `bgr1.<schoolId>.<readerId>.<secret>`
 * (shown once, only its hash is stored in a server-only document) and may do one thing: report a scanned code.
 */
const MAX_READERS = 20;
const RATE_PER_MINUTE = 60;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const newKey = (schoolId: string, readerId: string) => {
  const secret = randomBytes(24).toString("base64url");
  return { key: `bgr1.${schoolId}.${readerId}.${secret}`, hash: sha256(secret) };
};

export const createReader = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const name = str(req.data?.name, "name", 1, 40);
  await assertSchoolStaff(db, req, schoolId);
  const count = await db.collection(`schools/${schoolId}/readers`).count().get();
  if (count.data().count >= MAX_READERS) throw new HttpsError("resource-exhausted", "Too many readers.");
  const location = req.data?.location === "class" || req.data?.location === "gate" ? req.data.location : "auto"; // what a chip tap does
  const ref = db.collection(`schools/${schoolId}/readers`).doc();
  const { key, hash } = newKey(schoolId, ref.id);
  const batch = db.batch();
  batch.set(ref, { name, location, active: true, createdBy: req.auth.uid, createdAt: FieldValue.serverTimestamp(), lastSeenAt: null, lastResult: null });
  batch.set(db.doc(`schools/${schoolId}/readerSecrets/${ref.id}`), { keyHash: hash });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), { action: "reader.created", actorId: req.auth.uid, targetId: ref.id, details: { name }, createdAt: FieldValue.serverTimestamp() });
  await batch.commit();
  return { readerId: ref.id, key };
});

export const rotateReaderKey = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const readerId = str(req.data?.readerId, "readerId", 1, 128);
  await assertSchoolStaff(db, req, schoolId);
  const ref = db.doc(`schools/${schoolId}/readers/${readerId}`);
  if (!(await ref.get()).exists) throw new HttpsError("not-found", "Reader not found.");
  const { key, hash } = newKey(schoolId, readerId);
  const batch = db.batch();
  batch.set(db.doc(`schools/${schoolId}/readerSecrets/${readerId}`), { keyHash: hash });
  batch.update(ref, { active: true });
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), { action: "reader.keyRotated", actorId: req.auth.uid, targetId: readerId, details: {}, createdAt: FieldValue.serverTimestamp() });
  await batch.commit();
  return { key };
});

export const deleteReader = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const readerId = str(req.data?.readerId, "readerId", 1, 128);
  await assertSchoolStaff(db, req, schoolId);
  const ref = db.doc(`schools/${schoolId}/readers/${readerId}`);
  if (!(await ref.get()).exists) throw new HttpsError("not-found", "Reader not found.");
  const batch = db.batch();
  batch.delete(ref);
  batch.delete(db.doc(`schools/${schoolId}/readerSecrets/${readerId}`));
  batch.set(db.collection(`schools/${schoolId}/auditLog`).doc(), { action: "reader.deleted", actorId: req.auth.uid, targetId: readerId, details: {}, createdAt: FieldValue.serverTimestamp() });
  await batch.commit();
  return { deleted: true };
});

/** Verifies the key; returns the reader or null (unknown, wrong key or deleted - never says which). */
async function authenticateReader(db: Firestore, header: string | undefined) {
  const key = (header ?? "").replace(/^Bearer\s+/i, "").trim();
  const parts = key.split(".");
  if (parts.length !== 4 || parts[0] !== "bgr1" || parts.some((p) => !p) || key.length > 300) return null;
  const [, schoolId, readerId, secret] = parts;
  const [reader, sec] = await Promise.all([db.doc(`schools/${schoolId}/readers/${readerId}`).get(), db.doc(`schools/${schoolId}/readerSecrets/${readerId}`).get()]);
  if (!reader.exists || !sec.exists || !same(String(sec.data()?.keyHash), sha256(secret))) return null;
  return { schoolId, readerId, ref: reader.ref, active: reader.data()?.active !== false };
}

/** At most RATE_PER_MINUTE requests per reader and minute. */
async function underRateLimit(db: Firestore, ref: FirebaseFirestore.DocumentReference) {
  return db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data() ?? {};
    const now = Date.now();
    const w = d.rate && now - d.rate.start.toMillis() < 60_000 ? d.rate : { start: Timestamp.fromMillis(now), count: 0 };
    if (w.count >= RATE_PER_MINUTE) return false;
    tx.update(ref, { rate: { start: w.start, count: w.count + 1 } });
    return true;
  });
}

const RESULTS: Record<string, string> = { "failed-precondition": "used", "deadline-exceeded": "expired" };

/**
 * POST https://<region>-<project>.cloudfunctions.net/scanPickupToken
 * Header `Authorization: Bearer <reader key>`; body JSON `{"code":"bg1...."}`, plain text with the code,
 * or `{"ping":true}` as a heartbeat. Always answers JSON: `result` is ok | used | expired | unknown | pong,
 * plus `led` (green|red) for a simple device. HTTP 401 for a bad key, 429 for too many requests.
 */
export const scanPickupToken = onRequest({ cors: false, timeoutSeconds: 30 }, async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.status(405).json({ result: "error", led: "red" });
    return;
  }
  const db = getFirestore();
  // Wrong keys are counted per client address; an address with too many misses is refused before the key is even checked.
  const ip = req.ip ?? "unknown";
  if (!(await stillAllowed(db, "readerAuthFail", ip, 20, 5 * 60_000))) {
    res.status(429).json({ result: "rate_limited", led: "red" });
    return;
  }
  const reader = await authenticateReader(db, req.get("authorization") ?? req.get("x-api-key") ?? undefined);
  if (!reader || !reader.active) {
    await hit(db, "readerAuthFail", ip, 20, 5 * 60_000).catch(() => undefined);
    res.status(401).json({ result: "denied", led: "red" });
    return;
  }
  if (!(await underRateLimit(db, reader.ref))) {
    res.status(429).json({ result: "rate_limited", led: "red" });
    return;
  }
  const body = req.body;
  if (body && typeof body === "object" && body.ping === true) {
    await reader.ref.update({ lastSeenAt: FieldValue.serverTimestamp() });
    res.json({ result: "pong" });
    return;
  }
  if (body && typeof body === "object" && typeof body.chip === "string") {
    // A chip or card tapped on the reader (RFID module next to the QR scanner).
    const loc = String((await reader.ref.get()).data()?.location ?? "auto");
    const chipOut = await chipCore(db, reader.schoolId, body.chip.slice(0, 40), `reader:${reader.readerId}`, loc);
    await reader.ref.update({ lastSeenAt: FieldValue.serverTimestamp(), lastResult: chipOut.result }).catch(() => undefined);
    res.json({ result: chipOut.result, led: chipLed(chipOut.result), children: chipOut.children });
    return;
  }
  const raw = typeof body === "string" ? body : typeof body?.code === "string" ? body.code : "";
  let result = "unknown";
  let out: { children?: string[]; classes?: string[] } = {};
  try {
    if (raw.length < 10 || raw.length > 400) throw new HttpsError("invalid-argument", "Unknown code.");
    const p = parseScanCode(raw);
    if (p.schoolId !== reader.schoolId) throw new HttpsError("not-found", "Unknown code."); // a reader serves its own school only
    out = await scanCore(db, p.schoolId, p.batchId, p.secret, `reader:${reader.readerId}`);
    result = "ok";
  } catch (err) {
    result = err instanceof HttpsError ? (RESULTS[err.code] ?? "unknown") : "error";
    if (result === "error") {
      res.status(500).json({ result, led: "red" });
      return;
    }
  }
  await reader.ref.update({ lastSeenAt: FieldValue.serverTimestamp(), lastResult: result }).catch(() => undefined);
  res.json({ result, led: result === "ok" ? "green" : "red", ...(result === "ok" ? { children: out.children, classes: out.classes } : {}) });
});
