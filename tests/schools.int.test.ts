// Integration test against the Auth, Firestore and Functions emulators (npm run test:functions).
import { initializeApp as initAdmin, getApps as adminApps } from "firebase-admin/app";
import { getAuth as adminAuth } from "firebase-admin/auth";
import { getFirestore as adminDb } from "firebase-admin/firestore";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut } from "firebase/auth";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { beforeAll, describe, expect, it } from "vitest";

const PROJECT = "bodyguard-5a327";
if (!adminApps().length) initAdmin({ projectId: PROJECT });
const app = initializeApp({ apiKey: "demo-key", projectId: PROJECT });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const fns = getFunctions(app, "europe-west1");
connectFunctionsEmulator(fns, "127.0.0.1", 5001);

const call = <T = any>(name: string, data?: unknown) => httpsCallable(fns, name)(data).then((r) => r.data as T);
const code = async (p: Promise<unknown>) => p.then(() => "ok", (e) => e.code as string);

async function signUp(email: string, opts: { verified?: boolean; admin?: boolean } = {}) {
  const { user } = await createUserWithEmailAndPassword(auth, email, "heslo1234");
  if (opts.verified) await adminAuth().updateUser(user.uid, { emailVerified: true });
  if (opts.admin) await adminAuth().setCustomUserClaims(user.uid, { admin: true });
  await user.getIdToken(true);
  return user.uid;
}

let adminUid: string;
beforeAll(async () => {
  adminUid = await signUp("root@example.com", { verified: true, admin: true });
});

describe("createSchool", () => {
  it("rejects anonymous and non-admin callers", async () => {
    await signOut(auth);
    expect(await code(call("createSchool", { name: "ZŠ X", directorEmail: "d@example.com" }))).toBe("functions/unauthenticated");
    await signUp("plain@example.com", { verified: true });
    expect(await code(call("createSchool", { name: "ZŠ X", directorEmail: "d@example.com" }))).toBe("functions/permission-denied");
  });

  it("validates input", async () => {
    await signOut(auth);
    await auth.updateCurrentUser(null);
    const { user } = await (await import("firebase/auth")).signInWithEmailAndPassword(auth, "root@example.com", "heslo1234");
    await user.getIdToken(true);
    expect(await code(call("createSchool", { name: "x", directorEmail: "d@example.com" }))).toBe("functions/invalid-argument");
    expect(await code(call("createSchool", { name: "ZŠ X", directorEmail: "not-an-email" }))).toBe("functions/invalid-argument");
    expect(await code(call("createSchool", { name: "ZŠ X" }))).toBe("functions/invalid-argument");
  });

  it("creates a school with a unique join code and a pending director invite", async () => {
    const r = await call<{ schoolId: string; joinCode: string; directorAttached: boolean }>("createSchool", { name: "ZŠ Komenského", directorEmail: "Riaditel@Example.com" });
    expect(r.joinCode).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    expect(r.directorAttached).toBe(false);
    const db = adminDb();
    const school = (await db.doc(`schools/${r.schoolId}`).get()).data()!;
    expect(school).toMatchObject({ name: "ZŠ Komenského", status: "active", joinCode: r.joinCode, createdBy: adminUid });
    expect(school.settings.qrTtlSeconds).toBe(180);
    expect((await db.doc(`joinCodes/${r.joinCode}`).get()).data()?.schoolId).toBe(r.schoolId);
    const invites = await db.collection(`schools/${r.schoolId}/invites`).get();
    expect(invites.docs[0].data()).toMatchObject({ email: "riaditel@example.com", role: "director", status: "pending" });
    const audit = await db.collection(`schools/${r.schoolId}/auditLog`).get();
    expect(audit.docs.map((d) => d.data().action)).toContain("school.created");
  });

  it("gives two schools different join codes", async () => {
    const a = await call<{ joinCode: string }>("createSchool", { name: "ZŠ A", directorEmail: "a@example.com" });
    const b = await call<{ joinCode: string }>("createSchool", { name: "ZŠ B", directorEmail: "b@example.com" });
    expect(a.joinCode).not.toBe(b.joinCode);
  });
});

describe("director onboarding", () => {
  it("attaches an already registered and verified director immediately", async () => {
    await signOut(auth);
    const dirUid = await signUp("existing.dir@example.com", { verified: true });
    await signOut(auth);
    await auth.updateCurrentUser(null);
    await (await import("firebase/auth")).signInWithEmailAndPassword(auth, "root@example.com", "heslo1234");
    const r = await call<{ schoolId: string; directorAttached: boolean }>("createSchool", { name: "ZŠ Existing", directorEmail: "existing.dir@example.com" });
    expect(r.directorAttached).toBe(true);
    const m = (await adminDb().doc(`schools/${r.schoolId}/members/${dirUid}`).get()).data();
    expect(m).toMatchObject({ role: "director", status: "active" });
    expect((await adminDb().doc(`users/${dirUid}`).get()).data()?.schoolIds).toContain(r.schoolId);
  });

  it("claimInvites attaches a director who registers later, only once e-mail is verified", async () => {
    const r = await call<{ schoolId: string }>("createSchool", { name: "ZŠ Late", directorEmail: "late.dir@example.com" });
    await signOut(auth);
    const uid = await signUp("late.dir@example.com"); // not verified yet
    expect((await call<{ claimed: number }>("claimInvites")).claimed).toBe(0);
    expect((await adminDb().doc(`schools/${r.schoolId}/members/${uid}`).get()).exists).toBe(false);
    await adminAuth().updateUser(uid, { emailVerified: true });
    await auth.currentUser!.getIdToken(true);
    expect((await call<{ claimed: number }>("claimInvites")).claimed).toBe(1);
    expect((await adminDb().doc(`schools/${r.schoolId}/members/${uid}`).get()).data()).toMatchObject({ role: "director", status: "active" });
    expect((await call<{ claimed: number }>("claimInvites")).claimed).toBe(0); // idempotent
  });

  it("does not let a different user claim someone else's invite", async () => {
    await signOut(auth);
    await signUp("other@example.com", { verified: true });
    expect((await call<{ claimed: number }>("claimInvites")).claimed).toBe(0);
  });
});

describe("regenerateJoinCode", () => {
  it("lets the school's director rotate the code, and retires the old one", async () => {
    await signOut(auth);
    await auth.updateCurrentUser(null);
    const { signInWithEmailAndPassword } = await import("firebase/auth");
    await signInWithEmailAndPassword(auth, "root@example.com", "heslo1234");
    await auth.currentUser!.getIdToken(true);
    const school = await call<{ schoolId: string; joinCode: string }>("createSchool", { name: "ZŠ Rotate", directorEmail: "rot.dir@example.com" });
    await signOut(auth);
    const uid = await signUp("rot.dir@example.com", { verified: true });
    await call("claimInvites");
    const r = await call<{ joinCode: string }>("regenerateJoinCode", { schoolId: school.schoolId });
    expect(r.joinCode).not.toBe(school.joinCode);
    const db = adminDb();
    expect((await db.doc(`joinCodes/${school.joinCode}`).get()).exists).toBe(false);
    expect((await db.doc(`joinCodes/${r.joinCode}`).get()).data()?.schoolId).toBe(school.schoolId);
    expect((await db.doc(`schools/${school.schoolId}`).get()).data()?.joinCode).toBe(r.joinCode);
    expect(uid).toBeTruthy();
  });

  it("denies a stranger and anonymous callers, and reports unknown schools", async () => {
    await signOut(auth);
    expect(await code(call("regenerateJoinCode", { schoolId: "x" }))).toBe("functions/unauthenticated");
    await signUp("stranger@example.com", { verified: true });
    const db = adminDb();
    const any = (await db.collection("schools").limit(1).get()).docs[0];
    expect(await code(call("regenerateJoinCode", { schoolId: any.id }))).toBe("functions/permission-denied");
    expect(await code(call("regenerateJoinCode", { schoolId: "does-not-exist" }))).toBe("functions/not-found");
  });
});

// ---- join by code and approval ----
async function login(email: string) {
  const { signInWithEmailAndPassword } = await import("firebase/auth");
  await signOut(auth);
  await auth.updateCurrentUser(null);
  const { user } = await signInWithEmailAndPassword(auth, email, "heslo1234");
  await user.getIdToken(true);
  return user.uid;
}
const memberDoc = (schoolId: string, uid: string) => adminDb().doc(`schools/${schoolId}/members/${uid}`).get();

describe("join by code", () => {
  let schoolId = "";
  let joinCode = "";
  let directorUid = "";
  beforeAll(async () => {
    await login("root@example.com");
    const r = await call<{ schoolId: string; joinCode: string }>("createSchool", { name: "ZŠ Join", directorEmail: "join.dir@example.com" });
    schoolId = r.schoolId; joinCode = r.joinCode;
    await signOut(auth);
    directorUid = await signUp("join.dir@example.com", { verified: true });
    await call("claimInvites");
  });

  it("requires a signed-in user with a verified e-mail", async () => {
    await signOut(auth);
    expect(await code(call("requestJoin", { code: joinCode }))).toBe("functions/unauthenticated");
    await signUp("unverified@example.com");
    expect(await code(call("requestJoin", { code: joinCode }))).toBe("functions/failed-precondition");
  });

  it("answers every wrong code the same way and blocks guessing after 10 misses", async () => {
    await signOut(auth);
    const uid = await signUp("guesser@example.com", { verified: true });
    expect(await code(call("requestJoin", { code: "nonsense" }))).toBe("functions/not-found");
    expect(await code(call("requestJoin", { code: "AAAA-AAAA" }))).toBe("functions/not-found");
    for (let i = 0; i < 8; i++) await code(call("requestJoin", { code: "AAAA-AAAA" }));
    expect(await code(call("requestJoin", { code: joinCode }))).toBe("functions/resource-exhausted");
    expect((await memberDoc(schoolId, uid)).exists).toBe(false);
  });

  it("creates a pending request (case and dash tolerant) and is idempotent", async () => {
    await signOut(auth);
    const uid = await signUp("parent.one@example.com", { verified: true });
    await adminDb().doc(`users/${uid}`).set({ firstName: "Pavol", lastName: "Rodič" }, { merge: true });
    const r = await call<{ schoolName: string; status: string }>("requestJoin", { code: joinCode.toLowerCase().replace("-", " ") });
    expect(r).toMatchObject({ schoolName: "ZŠ Join", status: "pending" });
    expect((await memberDoc(schoolId, uid)).data()).toMatchObject({ status: "pending", firstName: "Pavol", email: "parent.one@example.com" });
    expect((await adminDb().doc(`users/${uid}`).get()).data()?.schoolIds).toContain(schoolId);
    expect((await call<{ status: string }>("requestJoin", { code: joinCode })).status).toBe("pending");
  });

  it("lets the director approve with a role and reject others; strangers and parents cannot review", async () => {
    await signOut(auth);
    const teacherUid = await signUp("teacher.one@example.com", { verified: true });
    await call("requestJoin", { code: joinCode });
    const parentUid = (await adminAuth().getUserByEmail("parent.one@example.com")).uid;

    // a pending user cannot approve anyone, not even themselves
    expect(await code(call("reviewMember", { schoolId, uid: teacherUid, decision: "approve", role: "teacher" }))).toBe("functions/permission-denied");

    await login("join.dir@example.com");
    expect(await code(call("reviewMember", { schoolId, uid: teacherUid, decision: "approve", role: "director" }))).toBe("functions/invalid-argument");
    expect(await code(call("reviewMember", { schoolId, uid: teacherUid, decision: "approve" }))).toBe("functions/invalid-argument");
    expect(await code(call("reviewMember", { schoolId, uid: directorUid, decision: "approve", role: "teacher" }))).toBe("functions/permission-denied");
    await call("reviewMember", { schoolId, uid: teacherUid, decision: "approve", role: "teacher" });
    await call("reviewMember", { schoolId, uid: parentUid, decision: "approve", role: "parent" });
    expect((await memberDoc(schoolId, teacherUid)).data()).toMatchObject({ role: "teacher", status: "active", approvedBy: directorUid });
    expect((await memberDoc(schoolId, parentUid)).data()).toMatchObject({ role: "parent", status: "active" });
    expect(await code(call("reviewMember", { schoolId, uid: teacherUid, decision: "approve", role: "teacher" }))).toBe("functions/failed-precondition");

    // an approved teacher cannot review requests
    await login("teacher.one@example.com");
    expect(await code(call("reviewMember", { schoolId, uid: parentUid, decision: "reject" }))).toBe("functions/permission-denied");
  });

  it("rejecting removes the request so the user can ask again", async () => {
    await signOut(auth);
    const uid = await signUp("rejected@example.com", { verified: true });
    await call("requestJoin", { code: joinCode });
    await login("join.dir@example.com");
    await call("reviewMember", { schoolId, uid, decision: "reject" });
    expect((await memberDoc(schoolId, uid)).exists).toBe(false);
    expect((await adminDb().doc(`users/${uid}`).get()).data()?.schoolIds ?? []).not.toContain(schoolId);
    const kinds = (await adminDb().collection(`schools/${schoolId}/auditLog`).get()).docs.map((d) => d.data().action);
    expect(kinds).toEqual(expect.arrayContaining(["member.joinRequested", "member.approved", "member.rejected"]));
  });

  it("keeps staff in one school, but a parent may also be staff elsewhere", async () => {
    await login("root@example.com");
    const other = await call<{ schoolId: string; joinCode: string }>("createSchool", { name: "ZŠ Other", directorEmail: "other.dir@example.com" });
    await signOut(auth);
    await signUp("other.dir@example.com", { verified: true });
    await call("claimInvites");
    await login("teacher.one@example.com"); // active teacher in school 1
    await call("requestJoin", { code: other.joinCode });
    const teacherUid = auth.currentUser!.uid;
    await login("other.dir@example.com");
    expect(await code(call("reviewMember", { schoolId: other.schoolId, uid: teacherUid, decision: "approve", role: "teacher" }))).toBe("functions/failed-precondition");
    expect(await code(call("reviewMember", { schoolId: other.schoolId, uid: teacherUid, decision: "approve", role: "parent" }))).toBe("ok");
  });
});
