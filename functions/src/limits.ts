import { createHash } from "node:crypto";
import { Timestamp, type Firestore } from "firebase-admin/firestore";
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";

const docOf = (db: Firestore, bucket: string, key: string) =>
  db.doc(`rateLimits/${createHash("sha256").update(`${bucket}:${key}`).digest("hex")}`);

/** Counts one hit in a fixed window. Returns false when the limit is already used up (the hit is then not counted). */
export async function hit(db: Firestore, bucket: string, key: string, max: number, windowMs: number): Promise<boolean> {
  const ref = docOf(db, bucket, key);
  return db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data();
    const now = Date.now();
    const fresh = !d || now - d.start >= windowMs;
    const count = fresh ? 0 : d!.count;
    if (count >= max) return false;
    const start = fresh ? now : d!.start;
    // expireAt lets a Firestore TTL policy on the field clean old counters up (see docs/SECURITY-CHECKLIST.md).
    tx.set(ref, { start, count: count + 1, expireAt: Timestamp.fromMillis(start + windowMs * 2) });
    return true;
  });
}

/** True while the limit is not used up; does not count anything. */
export async function stillAllowed(db: Firestore, bucket: string, key: string, max: number, windowMs: number): Promise<boolean> {
  const d = (await docOf(db, bucket, key).get()).data();
  return !d || Date.now() - d.start >= windowMs || d.count < max;
}

/** Throws resource-exhausted after `max` calls of `bucket` by `key` within the window. */
export async function limit(db: Firestore, bucket: string, key: string, max: number, windowMs: number) {
  if (!(await hit(db, bucket, key, max, windowMs))) throw new HttpsError("resource-exhausted", "Too many requests. Try again in a moment.");
}

/** Client address of a callable request (hashed with the bucket by the callers' keys, never stored in clear text). */
export const callerIp = (req: CallableRequest) => req.rawRequest?.ip ?? "unknown";
