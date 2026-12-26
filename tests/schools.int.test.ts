// Integration test against the Auth, Firestore and Functions emulators (npm run test:functions).
import { initializeApp as initAdmin, getApps as adminApps } from "firebase-admin/app";
import { getAuth as adminAuth } from "firebase-admin/auth";
import { getFirestore as adminDb, FieldValue, Timestamp } from "firebase-admin/firestore";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut } from "firebase/auth";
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
const msg = async (p: Promise<unknown>) => p.then(() => "ok", (e) => String(e.message).replace(/ \[\d+\]$/, ""));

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

// ---- classes ----
describe("classes", () => {
  let schoolId = "";
  let directorUid = "", teacherUid = "", parentUid = "", assistantUid = "";
  beforeAll(async () => {
    await login("root@example.com");
    const r = await call<{ schoolId: string; joinCode: string }>("createSchool", { name: "ZŠ Triedy", directorEmail: "cls.dir@example.com" });
    schoolId = r.schoolId;
    await signOut(auth);
    directorUid = await signUp("cls.dir@example.com", { verified: true });
    await call("claimInvites");
    for (const [email, role] of [["cls.teacher@example.com", "teacher"], ["cls.parent@example.com", "parent"], ["cls.assistant@example.com", "assistant"]]) {
      await signOut(auth);
      const uid = await signUp(email, { verified: true });
      await call("requestJoin", { code: r.joinCode });
      if (role === "teacher") teacherUid = uid; else if (role === "parent") parentUid = uid; else assistantUid = uid;
      await login("cls.dir@example.com");
      await call("reviewMember", { schoolId, uid, decision: "approve", role });
    }
  });

  it("only school staff create classes, names are free text but never blank", async () => {
    await login("cls.teacher@example.com");
    expect(await code(call("createClass", { schoolId, name: "1A" }))).toBe("functions/permission-denied");
    await login("cls.parent@example.com");
    expect(await code(call("createClass", { schoolId, name: "1A" }))).toBe("functions/permission-denied");
    await login("cls.dir@example.com");
    expect(await code(call("createClass", { schoolId, name: "" }))).toBe("functions/invalid-argument");
    expect(await code(call("createClass", { schoolId, name: "    " }))).toBe("functions/invalid-argument");
    expect(await code(call("createClass", { schoolId }))).toBe("functions/invalid-argument");
    expect(await code(call("createClass", { schoolId, name: "x".repeat(41) }))).toBe("functions/invalid-argument");
    const r = await call<{ classId: string }>("createClass", { schoolId, name: "SKD-3B" });
    expect((await adminDb().doc(`schools/${schoolId}/classes/${r.classId}`).get()).data()).toMatchObject({ name: "SKD-3B", teacherIds: [], archived: false });
  });

  it("assistants may create classes too, duplicates are refused ignoring case and spacing", async () => {
    await login("cls.assistant@example.com");
    await call("createClass", { schoolId, name: "1A" });
    expect(await code(call("createClass", { schoolId, name: "1a" }))).toBe("functions/already-exists");
    expect(await code(call("createClass", { schoolId, name: " 1A " }))).toBe("functions/already-exists");
  });

  it("assigns a teacher to several classes and removes them again", async () => {
    await login("cls.dir@example.com");
    const a = await call<{ classId: string }>("createClass", { schoolId, name: "2B" });
    const b = await call<{ classId: string }>("createClass", { schoolId, name: "3C" });
    await call("assignTeacher", { schoolId, classId: a.classId, uid: teacherUid, assigned: true });
    await call("assignTeacher", { schoolId, classId: b.classId, uid: teacherUid, assigned: true });
    await call("assignTeacher", { schoolId, classId: b.classId, uid: assistantUid, assigned: true });
    const db = adminDb();
    expect((await db.doc(`schools/${schoolId}/classes/${b.classId}`).get()).data()?.teacherIds.sort()).toEqual([assistantUid, teacherUid].sort());
    expect((await db.doc(`schools/${schoolId}/members/${teacherUid}`).get()).data()?.classIds.sort()).toEqual([a.classId, b.classId].sort());
    expect((await db.doc(`schools/${schoolId}/classes/${a.classId}`).get()).data()?.teachers[teacherUid]).toBeTruthy();
    await call("assignTeacher", { schoolId, classId: a.classId, uid: teacherUid, assigned: false });
    expect((await db.doc(`schools/${schoolId}/classes/${a.classId}`).get()).data()).toMatchObject({ teacherIds: [], teachers: {} });
    expect((await db.doc(`schools/${schoolId}/members/${teacherUid}`).get()).data()?.classIds).toEqual([b.classId]);
  });

  it("refuses parents, pending or unknown people and invalid input as class staff", async () => {
    await login("cls.dir@example.com");
    const c = await call<{ classId: string }>("createClass", { schoolId, name: "4D" });
    expect(await code(call("assignTeacher", { schoolId, classId: c.classId, uid: parentUid, assigned: true }))).toBe("functions/failed-precondition");
    expect(await code(call("assignTeacher", { schoolId, classId: c.classId, uid: "nobody", assigned: true }))).toBe("functions/failed-precondition");
    expect(await code(call("assignTeacher", { schoolId, classId: "missing", uid: teacherUid, assigned: true }))).toBe("functions/not-found");
    expect(await code(call("assignTeacher", { schoolId, classId: c.classId, uid: teacherUid }))).toBe("functions/invalid-argument");
    await login("cls.teacher@example.com");
    expect(await code(call("assignTeacher", { schoolId, classId: c.classId, uid: teacherUid, assigned: true }))).toBe("functions/permission-denied");
  });

  it("renames a class and keeps names unique", async () => {
    await login("cls.dir@example.com");
    const c = await call<{ classId: string }>("createClass", { schoolId, name: "5E" });
    expect(await code(call("renameClass", { schoolId, classId: c.classId, name: "1A" }))).toBe("functions/already-exists");
    await call("renameClass", { schoolId, classId: c.classId, name: "6.V" });
    expect((await adminDb().doc(`schools/${schoolId}/classes/${c.classId}`).get()).data()).toMatchObject({ name: "6.V", nameLower: "6.v" });
    await call("renameClass", { schoolId, classId: c.classId, name: "6.v" }); // same class, only the case changes
    expect(directorUid).toBeTruthy();
  });

  it("does not let a director of another school touch these classes", async () => {
    await login("root@example.com");
    await call("createSchool", { name: "ZŠ Cudzia", directorEmail: "cls.stranger@example.com" });
    await login("cls.parent@example.com"); // reuse: a plain account, then attach as foreign director
    await signOut(auth);
    await signUp("cls.stranger@example.com", { verified: true });
    await call("claimInvites");
    expect(await code(call("createClass", { schoolId, name: "HACK" }))).toBe("functions/permission-denied");
  });
});

describe("children", () => {
  let schoolId = "", classA = "", classB = "";
  let parentUid = "";
  beforeAll(async () => {
    await login("root@example.com");
    const r = await call<{ schoolId: string; joinCode: string }>("createSchool", { name: "ZŠ Deti", directorEmail: "kid.dir@example.com" });
    schoolId = r.schoolId;
    await signOut(auth);
    await signUp("kid.dir@example.com", { verified: true });
    await call("claimInvites");
    classA = (await call<{ classId: string }>("createClass", { schoolId, name: "1A" })).classId;
    classB = (await call<{ classId: string }>("createClass", { schoolId, name: "1B" })).classId;
    const uids: Record<string, string> = {};
    for (const [email, role] of [["kid.t1@example.com", "teacher"], ["kid.t2@example.com", "teacher"], ["kid.parent@example.com", "parent"], ["kid.parent2@example.com", "parent"]]) {
      await signOut(auth);
      uids[email] = await signUp(email, { verified: true });
      await call("requestJoin", { code: r.joinCode });
      await login("kid.dir@example.com");
      await call("reviewMember", { schoolId, uid: uids[email], decision: "approve", role });
    }
    parentUid = uids["kid.parent@example.com"];
    await call("assignTeacher", { schoolId, classId: classA, uid: uids["kid.t1@example.com"], assigned: true });
    await call("assignTeacher", { schoolId, classId: classB, uid: uids["kid.t2@example.com"], assigned: true });
  });

  it("only an approved parent adds a child, to an existing class", async () => {
    await signOut(auth);
    await signUp("kid.stranger@example.com", { verified: true }); // not a member of the school
    expect(await code(call("addChild", { schoolId, firstName: "Ema", lastName: "Nová", classId: classA }))).toBe("functions/permission-denied");
    await login("kid.parent@example.com");
    expect(await code(call("addChild", { schoolId, firstName: "", lastName: "Nový", classId: classA }))).toBe("functions/invalid-argument");
    expect(await code(call("addChild", { schoolId, firstName: "Ema", lastName: "Nová", classId: "missing" }))).toBe("functions/not-found");
    const r = await call<{ childId: string }>("addChild", { schoolId, firstName: "Ema", lastName: "Nová", classId: classA });
    expect((await adminDb().doc(`schools/${schoolId}/children/${r.childId}`).get()).data()).toMatchObject({ status: "pending", addedBy: parentUid, classId: classA, className: "1A" });
    // the same child again (a double tap on the add button) is refused, also with other letter case
    expect(await code(call("addChild", { schoolId, firstName: "ema", lastName: "NOVÁ", classId: classA }))).toBe("functions/already-exists");
  });

  it("the class teacher or leadership approves; another class's teacher and the parent cannot", async () => {
    await login("kid.parent@example.com");
    const { childId } = await call<{ childId: string }>("addChild", { schoolId, firstName: "Lukáš", lastName: "Starý", classId: classA });
    expect(await code(call("reviewChild", { schoolId, childId, decision: "approve" }))).toBe("functions/permission-denied");
    await login("kid.t2@example.com");
    expect(await code(call("reviewChild", { schoolId, childId, decision: "approve" }))).toBe("functions/permission-denied");
    await login("kid.t1@example.com");
    expect(await code(call("reviewChild", { schoolId, childId, decision: "maybe" }))).toBe("functions/invalid-argument");
    await call("reviewChild", { schoolId, childId, decision: "approve" });
    const db = adminDb();
    expect((await db.doc(`schools/${schoolId}/children/${childId}`).get()).data()).toMatchObject({ status: "active", familyId: parentUid });
    expect((await db.doc(`schools/${schoolId}/families/${parentUid}`).get()).data()).toMatchObject({ guardianIds: [parentUid] });
    expect(await code(call("reviewChild", { schoolId, childId, decision: "reject" }))).toBe("functions/failed-precondition");
  });

  it("siblings share one family and leadership can reject", async () => {
    await login("kid.parent@example.com");
    const a = await call<{ childId: string }>("addChild", { schoolId, firstName: "Sus", lastName: "Starý", classId: classB });
    const b = await call<{ childId: string }>("addChild", { schoolId, firstName: "Cudzie", lastName: "Dieťa", classId: classB });
    await login("kid.dir@example.com");
    await call("reviewChild", { schoolId, childId: a.childId, decision: "approve" });
    await call("reviewChild", { schoolId, childId: b.childId, decision: "reject" });
    const fam = (await adminDb().doc(`schools/${schoolId}/families/${parentUid}`).get()).data()!;
    expect(fam.childIds).toContain(a.childId);
    expect(fam.childIds).not.toContain(b.childId);
    expect((await adminDb().doc(`schools/${schoolId}/children/${b.childId}`).get()).data()!.status).toBe("rejected");
  });
});

describe("director role and role changes", () => {
  let schoolId = "";
  let deputyUid = "", teacherUid = "", dirUid = "";
  beforeAll(async () => {
    await login("root@example.com");
    const r = await call<{ schoolId: string; joinCode: string }>("createSchool", { name: "ZŠ Roly", directorEmail: "rl.dir@example.com" });
    schoolId = r.schoolId;
    await signOut(auth);
    dirUid = await signUp("rl.dir@example.com", { verified: true });
    await call("claimInvites");
    for (const [email, role] of [["rl.dep@example.com", "deputy"], ["rl.teacher@example.com", "teacher"], ["rl.new@example.com", "parent"]]) {
      await signOut(auth);
      const uid = await signUp(email, { verified: true });
      await call("requestJoin", { code: r.joinCode });
      if (role === "deputy") deputyUid = uid; else if (role === "teacher") teacherUid = uid;
      await login("rl.dir@example.com");
      if (email === "rl.new@example.com") continue; // stays pending
      await call("reviewMember", { schoolId, uid, decision: "approve", role });
    }
  });

  it("leadership cannot approve a director, the admin can", async () => {
    await login("rl.dir@example.com");
    const pending = (await adminDb().collection(`schools/${schoolId}/members`).where("status", "==", "pending").get()).docs[0].id;
    expect(await code(call("reviewMember", { schoolId, uid: pending, decision: "approve", role: "director" }))).toBe("functions/invalid-argument");
    await login("root@example.com");
    await call("reviewMember", { schoolId, uid: pending, decision: "approve", role: "director" });
    expect((await adminDb().doc(`schools/${schoolId}/members/${pending}`).get()).data()!.role).toBe("director");
  });

  it("changes a role, keeps it audited and clears classes when leaving teacher", async () => {
    await login("rl.dir@example.com");
    const cls = await call<{ classId: string }>("createClass", { schoolId, name: "9Z" });
    await call("assignTeacher", { schoolId, classId: cls.classId, uid: teacherUid, assigned: true });
    await call("changeMemberRole", { schoolId, uid: teacherUid, role: "gate" });
    const db = adminDb();
    expect((await db.doc(`schools/${schoolId}/members/${teacherUid}`).get()).data()).toMatchObject({ role: "gate", classIds: [] });
    expect((await db.doc(`schools/${schoolId}/classes/${cls.classId}`).get()).data()!.teacherIds).toEqual([]);
    const audit = await db.collection(`schools/${schoolId}/auditLog`).where("action", "==", "member.roleChanged").get();
    expect(audit.size).toBeGreaterThan(0);
  });

  it("guards role changes: not self, not directors (except admin), not directors via leadership", async () => {
    await login("rl.dep@example.com");
    expect(await code(call("changeMemberRole", { schoolId, uid: dirUid, role: "teacher" }))).toBe("functions/permission-denied");
    expect(await code(call("changeMemberRole", { schoolId, uid: deputyUid, role: "teacher" }))).toBe("functions/permission-denied");
    expect(await code(call("changeMemberRole", { schoolId, uid: teacherUid, role: "director" }))).toBe("functions/invalid-argument");
    await login("rl.teacher@example.com");
    expect(await code(call("changeMemberRole", { schoolId, uid: deputyUid, role: "parent" }))).toBe("functions/permission-denied");
    await login("root@example.com");
    await call("changeMemberRole", { schoolId, uid: dirUid, role: "deputy" });
    expect((await adminDb().doc(`schools/${schoolId}/members/${dirUid}`).get()).data()!.role).toBe("deputy");
  });
});

describe("pickup flow", () => {
  let schoolId = "", classA = "", classB = "";
  let childId = "", child2 = "";
  const login2 = login;
  beforeAll(async () => {
    await login("root@example.com");
    const r = await call<{ schoolId: string; joinCode: string }>("createSchool", { name: "ZŠ Vyzdvihnutie", directorEmail: "pk.dir@example.com" });
    schoolId = r.schoolId;
    await signOut(auth);
    await signUp("pk.dir@example.com", { verified: true });
    await call("claimInvites");
    classA = (await call<{ classId: string }>("createClass", { schoolId, name: "2A" })).classId;
    classB = (await call<{ classId: string }>("createClass", { schoolId, name: "2B" })).classId;
    const uids: Record<string, string> = {};
    for (const [email, role] of [["pk.ta@example.com", "teacher"], ["pk.tb@example.com", "teacher"], ["pk.gate@example.com", "gate"], ["pk.parent@example.com", "parent"], ["pk.other@example.com", "parent"]]) {
      await signOut(auth);
      uids[email] = await signUp(email, { verified: true });
      await call("requestJoin", { code: r.joinCode });
      await login2("pk.dir@example.com");
      await call("reviewMember", { schoolId, uid: uids[email], decision: "approve", role });
    }
    await call("assignTeacher", { schoolId, classId: classA, uid: uids["pk.ta@example.com"], assigned: true });
    await call("assignTeacher", { schoolId, classId: classB, uid: uids["pk.tb@example.com"], assigned: true });
    await login2("pk.parent@example.com");
    await adminDb().doc(`users/${(await adminAuth().getUserByEmail("pk.parent@example.com")).uid}`).set({ relation: "father" }, { merge: true });
    childId = (await call<{ childId: string }>("addChild", { schoolId, firstName: "Peter", lastName: "G.", classId: classA })).childId;
    child2 = (await call<{ childId: string }>("addChild", { schoolId, firstName: "Anna", lastName: "G.", classId: classB })).childId;
    await login2("pk.dir@example.com");
    await call("reviewChild", { schoolId, childId, decision: "approve" });
    await call("reviewChild", { schoolId, childId: child2, decision: "approve" });
  });

  it("only a guardian of an approved child creates a request, with a valid relation", async () => {
    await login("pk.other@example.com");
    expect(await code(call("createPickup", { schoolId, childIds: [childId] }))).toBe("functions/permission-denied");
    await login("pk.parent@example.com");
    expect(await code(call("createPickup", { schoolId, childIds: [] }))).toBe("functions/invalid-argument");
    // no family status in the profile: refused until it is set
    const uid = (await adminAuth().getUserByEmail("pk.parent@example.com")).uid;
    await adminDb().doc(`users/${uid}`).update({ relation: FieldValue.delete() });
    expect(await code(call("createPickup", { schoolId, childIds: [childId] }))).toBe("functions/failed-precondition");
    await adminDb().doc(`users/${uid}`).update({ relation: "father" });
  });

  it("runs the whole flow: QR, scan, teacher, gate; a code works once", async () => {
    await login("pk.parent@example.com");
    const q = await call<{ code: string; batchId: string }>("createPickup", { schoolId, childIds: [childId] });
    expect(await code(call("createPickup", { schoolId, childIds: [childId] }))).toBe("functions/already-exists");
    const db = adminDb();
    const secrets = (await db.doc(`schools/${schoolId}/pickupSecrets/${q.batchId}`).get()).data()!;
    expect(JSON.stringify(secrets)).not.toContain(q.code.split(".")[3]); // only a hash is stored

    expect(await code(call("scanPickup", { code: q.code }))).toBe("functions/permission-denied"); // parents cannot scan
    await login("pk.gate@example.com");
    expect(await code(call("scanPickup", { code: q.code.slice(0, -2) + "xx" }))).toBe("functions/not-found");
    const scan = await call<{ children: string[]; classes: string[] }>("scanPickup", { code: q.code });
    expect(scan).toMatchObject({ children: ["Peter G."], classes: ["2A"] });
    expect(await code(call("scanPickup", { code: q.code }))).toBe("functions/failed-precondition");

    const reqSnap = await db.collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", childId).get();
    const requestId = reqSnap.docs[0].id;
    expect(reqSnap.docs[0].data()).toMatchObject({ status: "scanned", active: true, relation: "father", className: "2A" }); // read from the profile

    await login("pk.tb@example.com");
    expect(await code(call("markSentToLocker", { schoolId, requestId }))).toBe("functions/permission-denied");
    await login("pk.ta@example.com");
    await call("markSentToLocker", { schoolId, requestId });
    expect(await code(call("markSentToLocker", { schoolId, requestId }))).toBe("functions/failed-precondition");
    await login("pk.parent@example.com");
    expect(await code(call("confirmReceived", { schoolId, requestId }))).toBe("functions/failed-precondition"); // not through the gate yet
    await login("pk.ta@example.com");
    expect(await code(call("confirmHandover", { schoolId, requestId }))).toBe("functions/permission-denied");
    await login("pk.gate@example.com");
    await call("confirmHandover", { schoolId, requestId });
    expect((await db.doc(`schools/${schoolId}/pickupRequests/${requestId}`).get()).data()).toMatchObject({ status: "handed_over", active: false, teacherUnconfirmed: false });

    // the parent confirms the child is with them (only the requester, only after the gate)
    await login("pk.gate@example.com");
    expect(await code(call("confirmReceived", { schoolId, requestId }))).toBe("functions/permission-denied");
    await login("pk.parent@example.com");
    expect(await call<{ status: string }>("confirmReceived", { schoolId, requestId })).toEqual({ status: "confirmed" });
    expect(await call<{ status: string }>("confirmReceived", { schoolId, requestId })).toEqual({ status: "already" });
    expect((await db.doc(`schools/${schoolId}/pickupRequests/${requestId}`).get()).get("receivedConfirmedAt")).toBeTruthy();
  });

  it("targets only the class teachers' devices that have notifications on", async () => {
    const db = adminDb();
    const ta = (await adminAuth().getUserByEmail("pk.ta@example.com")).uid;
    const tb = (await adminAuth().getUserByEmail("pk.tb@example.com")).uid;
    await db.doc(`users/${ta}/devices/phone`).set({ token: "t-a-phone", enabled: true, locale: "sk" });
    await db.doc(`users/${ta}/devices/tablet`).set({ token: "t-a-tablet", enabled: false, locale: "sk" }); // this device is off
    await db.doc(`users/${tb}/devices/phone`).set({ token: "t-b-phone", enabled: true, locale: "en" }); // other class
    await login("pk.parent@example.com");
    const q = await call<{ code: string }>("createPickup", { schoolId, childIds: [childId] });
    await login("pk.gate@example.com");
    await call("scanPickup", { code: q.code });
    const audit = await db.collection(`schools/${schoolId}/auditLog`).where("action", "==", "pickup.notified").get();
    const last = audit.docs.map((d) => d.data()).sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis())[0];
    expect(last.details).toEqual({ users: 1, devices: 1 });
    const reqs = await db.collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", childId).where("status", "==", "scanned").get();
    for (const d of reqs.docs) await call("confirmHandover", { schoolId, requestId: d.id });
  });

  it("the gate can hand over without the teacher, which is flagged; expired and cancelled codes fail", async () => {
    await login("pk.parent@example.com");
    const q = await call<{ code: string; batchId: string }>("createPickup", { schoolId, childIds: [childId, child2] });
    const db = adminDb();
    await login("pk.gate@example.com");
    await call("scanPickup", { code: q.code });
    const reqs = await db.collection(`schools/${schoolId}/pickupRequests`).where("batchId", "==", q.batchId).get();
    expect(reqs.size).toBe(2);
    for (const d of reqs.docs) await call("confirmHandover", { schoolId, requestId: d.id });
    expect((await reqs.docs[0].ref.get()).data()).toMatchObject({ status: "handed_over", teacherUnconfirmed: true });

    await login("pk.parent@example.com");
    const q2 = await call<{ code: string; batchId: string }>("createPickup", { schoolId, childIds: [childId] });
    await call("cancelPickup", { schoolId, batchId: q2.batchId });
    await login("pk.gate@example.com");
    expect(await code(call("scanPickup", { code: q2.code }))).toBe("functions/failed-precondition");

    await login("pk.parent@example.com");
    const q3 = await call<{ code: string; batchId: string }>("createPickup", { schoolId, childIds: [childId] });
    await db.doc(`schools/${schoolId}/pickupSecrets/${q3.batchId}`).update({ expiresAt: new Date(Date.now() - 1000) });
    await login("pk.gate@example.com");
    expect(await code(call("scanPickup", { code: q3.code }))).toBe("functions/deadline-exceeded");
  });

  it("anyone with a role may be a parent too, but nobody approves their own child", async () => {
    await login("pk.ta@example.com");
    const own = await call<{ childId: string }>("addChild", { schoolId, firstName: "Syn", lastName: "Učiteľov", classId: classA });
    expect(await code(call("reviewChild", { schoolId, childId: own.childId, decision: "approve" }))).toBe("functions/permission-denied");
    await login("pk.dir@example.com");
    await call("reviewChild", { schoolId, childId: own.childId, decision: "approve" });
  });

  describe("advance pickup", () => {
    let kidId = "";
    const requestsOf = async (id: string) => (await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", id).get()).docs;
    it("only leadership changes the setting, and the default is off", async () => {
      await login("pk.parent@example.com");
      expect(await code(call("updatePickupSettings", { schoolId, advancePickup: "qr", advanceMinutes: 30 }))).toBe("functions/permission-denied");
      kidId = (await call<{ childId: string }>("addChild", { schoolId, firstName: "Mia", lastName: "G.", classId: classA })).childId;
      await login("pk.dir@example.com");
      await call("reviewChild", { schoolId, childId: kidId, decision: "approve" });
      await login("pk.parent@example.com");
      expect(await code(call("announcePickup", { schoolId, childIds: [kidId] }))).toBe("functions/failed-precondition");
      await login("pk.dir@example.com");
      expect(await code(call("updatePickupSettings", { schoolId, advancePickup: "sometimes", advanceMinutes: 30 }))).toBe("functions/invalid-argument");
      expect(await code(call("updatePickupSettings", { schoolId, advancePickup: "qr", advanceMinutes: 500 }))).toBe("functions/invalid-argument");
      expect(await call("updatePickupSettings", { schoolId, advancePickup: "qr", advanceMinutes: 30 })).toMatchObject({ advancePickup: "qr" });
    });
    it("two steps: the teacher gets it at once, the gate needs the QR before the hand-over", async () => {
      await login("pk.other@example.com");
      expect(await code(call("announcePickup", { schoolId, childIds: [kidId] }))).toBe("functions/permission-denied");
      await login("pk.parent@example.com");
      const a = await call<{ batchId: string; mode: string }>("announcePickup", { schoolId, childIds: [kidId] });
      expect(a.mode).toBe("qr");
      expect(await code(call("announcePickup", { schoolId, childIds: [kidId] }))).toBe("functions/already-exists");
      const [r] = await requestsOf(kidId);
      expect(r.data()).toMatchObject({ status: "scanned", active: true, advance: true, arrived: false, relation: "father" });
      await login("pk.ta@example.com");
      await call("markSentToLocker", { schoolId, requestId: r.id });
      await login("pk.gate@example.com");
      expect(await code(call("confirmHandover", { schoolId, requestId: r.id }))).toBe("functions/failed-precondition"); // not verified yet
      await login("pk.other@example.com");
      expect(await code(call("arrivePickup", { schoolId, batchId: a.batchId }))).toBe("functions/failed-precondition");
      await login("pk.parent@example.com");
      const q = await call<{ mode: string; code: string }>("arrivePickup", { schoolId, batchId: a.batchId });
      expect(q.mode).toBe("qr");
      expect((await requestsOf(kidId))[0].data()).toMatchObject({ arriving: true, arrived: false }); // the gate shows "parent is showing the QR"
      await login("pk.gate@example.com");
      expect(await call("scanPickup", { code: q.code })).toMatchObject({ children: ["Mia G."] });
      expect(await code(call("scanPickup", { code: q.code }))).toBe("functions/failed-precondition"); // single use
      expect((await requestsOf(kidId))[0].data()).toMatchObject({ arrived: true, status: "sent_to_locker" });
      await call("confirmHandover", { schoolId, requestId: r.id });
      expect((await requestsOf(kidId))[0].data()).toMatchObject({ status: "handed_over", active: false });
      // A mistaken hand-over can be taken back by the gate, until the parent has confirmed receiving the child.
      await login("pk.parent@example.com");
      expect(await code(call("returnToGate", { schoolId, requestId: r.id }))).toBe("functions/permission-denied");
      await login("pk.gate@example.com");
      expect(await call("returnToGate", { schoolId, requestId: r.id })).toEqual({ status: "returned" });
      const again = (await requestsOf(kidId))[0].data();
      expect(again).toMatchObject({ status: "sent_to_locker", active: true, returnedToGateBy: expect.any(String) });
      expect(again.handedOverAt).toBeUndefined();
      expect(await code(call("returnToGate", { schoolId, requestId: r.id }))).toBe("functions/failed-precondition"); // not handed over now
      await call("confirmHandover", { schoolId, requestId: r.id });
      await adminDb().doc(`schools/${schoolId}/pickupRequests/${r.id}`).update({ receivedConfirmedAt: new Date() });
      expect(await code(call("returnToGate", { schoolId, requestId: r.id }))).toBe("functions/failed-precondition"); // parent confirmed
    });
    it("one step: the gatekeeper checks the parent in person", async () => {
      await login("pk.dir@example.com");
      await call("updatePickupSettings", { schoolId, advancePickup: "gate", advanceMinutes: 30 });
      await login("pk.parent@example.com");
      const a = await call<{ batchId: string }>("announcePickup", { schoolId, childIds: [kidId] });
      expect(await call("arrivePickup", { schoolId, batchId: a.batchId })).toMatchObject({ mode: "gate" });
      const docs = await requestsOf(kidId);
      const open = docs.find((d) => d.data().active === true)!;
      expect(open.data()).toMatchObject({ arrived: true });
      await login("pk.gate@example.com");
      await call("confirmHandover", { schoolId, requestId: open.id }); // no QR in this mode
      expect((await adminDb().doc(open.ref.path).get()).data()).toMatchObject({ status: "handed_over" });
    });
    it("the parent can withdraw the announcement, and an announcement that was not followed expires", async () => {
      await login("pk.parent@example.com");
      const a = await call<{ batchId: string }>("announcePickup", { schoolId, childIds: [kidId] });
      expect(await call("cancelPickup", { schoolId, batchId: a.batchId })).toMatchObject({ cancelled: 1 });
      const b = await call<{ batchId: string }>("announcePickup", { schoolId, childIds: [kidId] });
      const live = (await requestsOf(kidId)).find((d) => d.data().active === true)!;
      await live.ref.update({ advanceExpiresAt: Timestamp.fromMillis(Date.now() - 1000) });
      // the next call sweeps the stale request, so a new announcement is possible
      const c = await call<{ batchId: string }>("announcePickup", { schoolId, childIds: [kidId] });
      expect(c.batchId).not.toBe(b.batchId);
      expect((await adminDb().doc(live.ref.path).get()).data()).toMatchObject({ status: "cancelled", active: false, expired: true });
      await call("cancelPickup", { schoolId, batchId: c.batchId });
    });
  });
});

describe("family: second guardian and other members", () => {
  let schoolId = "", classA = "", classB = "", childId = "", familyId = "";
  const uids: Record<string, string> = {};
  beforeAll(async () => {
    await login("root@example.com");
    const r = await call<{ schoolId: string; joinCode: string }>("createSchool", { name: "ZŠ Rodina", directorEmail: "fm.dir@example.com" });
    schoolId = r.schoolId;
    await signOut(auth);
    await signUp("fm.dir@example.com", { verified: true });
    await call("claimInvites");
    classA = (await call<{ classId: string }>("createClass", { schoolId, name: "1A" })).classId;
    classB = (await call<{ classId: string }>("createClass", { schoolId, name: "1B" })).classId;
    const people: [string, string, string][] = [["fm.ta@example.com", "teacher", ""], ["fm.tb@example.com", "teacher", ""], ["fm.mom@example.com", "parent", "mother"], ["fm.dad@example.com", "parent", "father"], ["fm.gran@example.com", "parent", "grandmother"], ["fm.third@example.com", "parent", "other"], ["fm.out@example.com", "parent", "aunt"]];
    for (const [email, role, relation] of people) {
      await signOut(auth);
      uids[email] = await signUp(email, { verified: true });
      if (relation) await adminDb().doc(`users/${uids[email]}`).set({ relation, firstName: relation, lastName: "X" }, { merge: true });
      await call("requestJoin", { code: r.joinCode });
      await login("fm.dir@example.com");
      await call("reviewMember", { schoolId, uid: uids[email], decision: "approve", role });
    }
    await call("assignTeacher", { schoolId, classId: classA, uid: uids["fm.ta@example.com"], assigned: true });
    await call("assignTeacher", { schoolId, classId: classB, uid: uids["fm.tb@example.com"], assigned: true });
    await login("fm.mom@example.com");
    childId = (await call<{ childId: string }>("addChild", { schoolId, firstName: "Lea", lastName: "M.", classId: classA })).childId;
    await login("fm.dir@example.com");
    await call("reviewChild", { schoolId, childId, decision: "approve" });
    familyId = uids["fm.mom@example.com"];
  });

  it("only a guardian creates a code, with a valid kind", async () => {
    await login("fm.gran@example.com");
    expect(await code(call("createFamilyCode", { schoolId, familyId, kind: "member" }))).toBe("functions/permission-denied");
    await login("fm.mom@example.com");
    expect(await code(call("createFamilyCode", { schoolId, familyId, kind: "boss" }))).toBe("functions/invalid-argument");
    const c = await call<{ code: string }>("createFamilyCode", { schoolId, familyId, kind: "guardian" });
    expect(c.code).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    expect((await adminDb().doc(`familyCodes/${c.code}`).get()).data()).toMatchObject({ schoolId, familyId, kind: "guardian", used: false, createdBy: uids["fm.mom@example.com"] });
  });

  it("claiming creates a request routed to the class teacher; the code works once", async () => {
    await login("fm.mom@example.com");
    const c = await call<{ code: string }>("createFamilyCode", { schoolId, familyId, kind: "guardian" });
    await login("fm.dad@example.com");
    expect(await code(call("claimFamilyCode", { code: "ZZZZ-ZZZZ" }))).toBe("functions/not-found");
    const r = await call<{ requestId: string; status: string }>("claimFamilyCode", { code: c.code.toLowerCase().replace("-", "") });
    expect(r.status).toBe("pending");
    const req = (await adminDb().doc(`schools/${schoolId}/familyRequests/${r.requestId}`).get()).data()!;
    expect(req).toMatchObject({ familyId, kind: "guardian", relation: "father", requesterId: uids["fm.dad@example.com"], status: "pending", classNames: ["1A"] });
    expect(req.reviewerIds).toEqual([uids["fm.ta@example.com"]]);
    await login("fm.gran@example.com");
    expect(await code(call("claimFamilyCode", { code: c.code }))).toBe("functions/not-found"); // used
    // not yet part of the family
    expect((await adminDb().doc(`schools/${schoolId}/families/${familyId}`).get()).data()!.guardianIds).toEqual([familyId]);
  });

  it("the class teacher approves; another class's teacher and the requester cannot", async () => {
    const pending = (await adminDb().collection(`schools/${schoolId}/familyRequests`).where("status", "==", "pending").get()).docs[0];
    await login("fm.dad@example.com");
    expect(await code(call("reviewFamilyRequest", { schoolId, requestId: pending.id, decision: "approve" }))).toBe("functions/permission-denied");
    await login("fm.tb@example.com");
    expect(await code(call("reviewFamilyRequest", { schoolId, requestId: pending.id, decision: "approve" }))).toBe("functions/permission-denied");
    await login("fm.ta@example.com");
    expect(await call("reviewFamilyRequest", { schoolId, requestId: pending.id, decision: "approve" })).toEqual({ status: "approved" });
    expect(await code(call("reviewFamilyRequest", { schoolId, requestId: pending.id, decision: "approve" }))).toBe("functions/failed-precondition");
    const fam = (await adminDb().doc(`schools/${schoolId}/families/${familyId}`).get()).data()!;
    expect(fam.guardianIds).toEqual([familyId, uids["fm.dad@example.com"]]);
    const child = (await adminDb().doc(`schools/${schoolId}/children/${childId}`).get()).data()!;
    expect(child.viewerIds).toContain(uids["fm.dad@example.com"]);
    expect((await adminDb().doc(`schools/${schoolId}/families/${familyId}/people/${uids["fm.dad@example.com"]}`).get()).data()).toMatchObject({ kind: "guardian", relation: "father" });
  });

  it("allows at most two guardians, but any number of members", async () => {
    await login("fm.dad@example.com");
    expect(await code(call("createFamilyCode", { schoolId, familyId, kind: "guardian" }))).toBe("functions/resource-exhausted");
    const m1 = await call<{ code: string }>("createFamilyCode", { schoolId, familyId, kind: "member" });
    await login("fm.gran@example.com");
    const r = await call<{ requestId: string }>("claimFamilyCode", { code: m1.code });
    await login("fm.dir@example.com"); // leadership may approve too
    await call("reviewFamilyRequest", { schoolId, requestId: r.requestId, decision: "approve" });
    const fam = (await adminDb().doc(`schools/${schoolId}/families/${familyId}`).get()).data()!;
    expect(fam.memberIds).toEqual([uids["fm.gran@example.com"]]);
    await login("fm.mom@example.com");
    const m2 = await call<{ code: string }>("createFamilyCode", { schoolId, familyId, kind: "member" });
    await login("fm.third@example.com");
    const r2 = await call<{ requestId: string }>("claimFamilyCode", { code: m2.code });
    await login("fm.ta@example.com");
    await call("reviewFamilyRequest", { schoolId, requestId: r2.requestId, decision: "approve" });
    expect((await adminDb().doc(`schools/${schoolId}/families/${familyId}`).get()).data()!.memberIds).toHaveLength(2);
  });

  it("a family member can request a pickup; a stranger cannot; requests are visible to the family", async () => {
    await login("fm.gran@example.com");
    const q = await call<{ batchId: string }>("createPickup", { schoolId, childIds: [childId] });
    const reqDoc = (await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("batchId", "==", q.batchId).get()).docs[0].data();
    expect(reqDoc).toMatchObject({ requestedBy: uids["fm.gran@example.com"], relation: "grandmother" });
    expect(reqDoc.viewerIds).toEqual(expect.arrayContaining([uids["fm.gran@example.com"], uids["fm.mom@example.com"], uids["fm.dad@example.com"]]));
    await login("fm.out@example.com");
    expect(await code(call("createPickup", { schoolId, childIds: [childId] }))).toBe("functions/permission-denied");
    await login("fm.mom@example.com");
    expect(await code(call("createPickup", { schoolId, childIds: [childId] }))).toBe("functions/already-exists"); // grandma's request is live
  });

  it("rejection leaves the family unchanged; own and repeated codes are refused", async () => {
    await login("fm.mom@example.com");
    const c = await call<{ code: string }>("createFamilyCode", { schoolId, familyId, kind: "member" });
    expect(await code(call("claimFamilyCode", { code: c.code }))).toBe("functions/invalid-argument"); // own code
    await login("fm.out@example.com");
    const r = await call<{ requestId: string }>("claimFamilyCode", { code: c.code });
    await login("fm.ta@example.com");
    await call("reviewFamilyRequest", { schoolId, requestId: r.requestId, decision: "reject" });
    expect((await adminDb().doc(`schools/${schoolId}/families/${familyId}`).get()).data()!.memberIds).not.toContain(uids["fm.out@example.com"]);
    await login("fm.gran@example.com");
    const c2 = await call<{ code: string }>("createFamilyCode", { schoolId, familyId, kind: "member" }).catch((e) => e.code);
    expect(c2).toBe("functions/permission-denied"); // a plain member cannot invite
  });

  it("a guardian removes a member, only leadership removes a guardian", async () => {
    await login("fm.mom@example.com");
    expect(await code(call("removeFamilyMember", { schoolId, familyId, uid: uids["fm.dad@example.com"] }))).toBe("functions/permission-denied");
    await call("removeFamilyMember", { schoolId, familyId, uid: uids["fm.third@example.com"] });
    const fam = (await adminDb().doc(`schools/${schoolId}/families/${familyId}`).get()).data()!;
    expect(fam.memberIds).toEqual([uids["fm.gran@example.com"]]);
    expect((await adminDb().doc(`schools/${schoolId}/children/${childId}`).get()).data()!.viewerIds).not.toContain(uids["fm.third@example.com"]);
    await login("fm.dir@example.com");
    await call("removeFamilyMember", { schoolId, familyId, uid: uids["fm.dad@example.com"] });
    expect((await adminDb().doc(`schools/${schoolId}/families/${familyId}`).get()).data()!.guardianIds).toEqual([familyId]);
    expect(await code(call("removeFamilyMember", { schoolId, familyId, uid: familyId }))).toBe("functions/failed-precondition"); // last guardian
  });
});

describe("removing members and deleting accounts", () => {
  let schoolId = "", classA = "";
  const uids: Record<string, string> = {};
  const fam = (id: string) => adminDb().doc(`schools/${schoolId}/families/${id}`);
  beforeAll(async () => {
    await login("root@example.com");
    const r = await call<{ schoolId: string; joinCode: string }>("createSchool", { name: "ZŠ Zmazanie", directorEmail: "dl.dir@example.com" });
    schoolId = r.schoolId;
    await signOut(auth);
    uids["dl.dir@example.com"] = await signUp("dl.dir@example.com", { verified: true });
    await call("claimInvites");
    classA = (await call<{ classId: string }>("createClass", { schoolId, name: "3A" })).classId;
    for (const [email, role] of [["dl.t@example.com", "teacher"], ["dl.mom@example.com", "parent"], ["dl.dad@example.com", "parent"], ["dl.solo@example.com", "parent"], ["dl.gran@example.com", "parent"]]) {
      await signOut(auth);
      uids[email] = await signUp(email, { verified: true });
      await adminDb().doc(`users/${uids[email]}`).set({ firstName: email.split(".")[1].split("@")[0], lastName: "X", relation: "mother" }, { merge: true });
      await call("requestJoin", { code: r.joinCode });
      await login("dl.dir@example.com");
      await call("reviewMember", { schoolId, uid: uids[email], decision: "approve", role });
    }
    await call("assignTeacher", { schoolId, classId: classA, uid: uids["dl.t@example.com"], assigned: true });
    const db = adminDb();
    const mom = uids["dl.mom@example.com"], dad = uids["dl.dad@example.com"], solo = uids["dl.solo@example.com"], gran = uids["dl.gran@example.com"];
    // family 1: mom + dad guardians, gran member, child added by mom; family 2: solo parent only
    await db.doc(`schools/${schoolId}/children/k1`).set({ firstName: "Lea", lastName: "M.", classId: classA, className: "3A", status: "active", addedBy: mom, familyId: mom, viewerIds: [mom, dad, gran] });
    await fam(mom).set({ guardianIds: [mom, dad], memberIds: [gran], childIds: ["k1"] });
    await db.doc(`schools/${schoolId}/families/${mom}/people/${dad}`).set({ name: "dad", kind: "guardian", relation: "father" });
    await db.doc(`schools/${schoolId}/families/${mom}/people/${gran}`).set({ name: "gran", kind: "member", relation: "grandmother" });
    await db.doc(`schools/${schoolId}/children/k2`).set({ firstName: "Sam", lastName: "S.", classId: classA, className: "3A", status: "active", addedBy: solo, familyId: solo, viewerIds: [solo] });
    await fam(solo).set({ guardianIds: [solo], memberIds: [], childIds: ["k2"] });
    await db.doc(`schools/${schoolId}/pickupRequests/p1`).set({ childId: "k1", batchId: "b1", requestedBy: mom, requesterName: "Eva", viewerIds: [mom, dad, gran], status: "handed_over", familyId: mom });
    await db.doc(`schools/${schoolId}/pickupRequests/p2`).set({ childId: "k2", batchId: "b2", requestedBy: solo, requesterName: "Solo", viewerIds: [solo], status: "handed_over", familyId: solo });
    await db.doc(`schools/${schoolId}/pickupSecrets/b2`).set({ tokenHash: "x", used: true });
    await db.doc(`familyCodes/ZZZZ-9999`).set({ schoolId, familyId: solo, kind: "member", createdBy: solo, used: false, expiresAt: new Date(Date.now() + 1e6) });
  });

  it("only leadership removes members; a director only by the admin; not yourself", async () => {
    await login("dl.mom@example.com");
    expect(await code(call("removeMember", { schoolId, uid: uids["dl.gran@example.com"] }))).toBe("functions/permission-denied");
    await login("dl.dir@example.com");
    expect(await code(call("removeMember", { schoolId, uid: uids["dl.dir@example.com"] }))).toBe("functions/permission-denied");
    expect(await code(call("removeMember", { schoolId, uid: "nobody" }))).toBe("functions/not-found");
  });

  it("removing a teacher clears the class; removing a guardian keeps the family and hands the child to the other guardian", async () => {
    await login("dl.dir@example.com");
    await call("removeMember", { schoolId, uid: uids["dl.t@example.com"] });
    const cls = (await adminDb().doc(`schools/${schoolId}/classes/${classA}`).get()).data()!;
    expect(cls.teacherIds).toEqual([]);
    expect((await adminDb().doc(`schools/${schoolId}/members/${uids["dl.t@example.com"]}`).get()).exists).toBe(false);
    expect((await adminDb().doc(`users/${uids["dl.t@example.com"]}`).get()).data()!.schoolIds).not.toContain(schoolId);

    await call("removeMember", { schoolId, uid: uids["dl.mom@example.com"] });
    const f = (await fam(uids["dl.mom@example.com"]).get()).data()!;
    expect(f.guardianIds).toEqual([uids["dl.dad@example.com"]]);
    const child = (await adminDb().doc(`schools/${schoolId}/children/k1`).get()).data()!;
    expect(child.addedBy).toBe(uids["dl.dad@example.com"]);
    expect(child.viewerIds).not.toContain(uids["dl.mom@example.com"]);
    const p1 = (await adminDb().doc(`schools/${schoolId}/pickupRequests/p1`).get()).data()!; // history stays, anonymised
    expect(p1).toMatchObject({ requestedBy: "deleted", requesterName: "" });
  });

  it("a family member can be removed from the school too", async () => {
    await login("dl.dir@example.com");
    await call("removeMember", { schoolId, uid: uids["dl.gran@example.com"] });
    expect((await fam(uids["dl.mom@example.com"]).get()).data()!.memberIds).toEqual([]);
    expect((await adminDb().doc(`schools/${schoolId}/children/k1`).get()).data()!.viewerIds).toEqual([uids["dl.dad@example.com"]]);
  });

  it("deleting the account of a sole guardian removes the family, children, history, codes, profile and the sign-in", async () => {
    await login("dl.solo@example.com");
    expect(await call("deleteAccount")).toEqual({ deleted: true });
    const solo = uids["dl.solo@example.com"];
    expect((await fam(solo).get()).exists).toBe(false);
    expect((await adminDb().doc(`schools/${schoolId}/children/k2`).get()).exists).toBe(false);
    expect((await adminDb().doc(`schools/${schoolId}/pickupRequests/p2`).get()).exists).toBe(false);
    expect((await adminDb().doc(`schools/${schoolId}/pickupSecrets/b2`).get()).exists).toBe(false);
    expect((await adminDb().doc(`familyCodes/ZZZZ-9999`).get()).exists).toBe(false);
    expect((await adminDb().doc(`schools/${schoolId}/members/${solo}`).get()).exists).toBe(false);
    expect((await adminDb().doc(`users/${solo}`).get()).exists).toBe(false);
    await expect(adminAuth().getUser(solo)).rejects.toBeTruthy();
    const audit = (await adminDb().collection(`schools/${schoolId}/auditLog`).where("action", "==", "account.deleted").get()).docs;
    expect(audit.length).toBeGreaterThan(0);
  });

  it("deleting a guardian's account keeps the family for the other guardian; the admin account is protected", async () => {
    await login("dl.dad@example.com");
    expect(await call("deleteAccount")).toEqual({ deleted: true });
    // dad was the last guardian here (mom was removed): the family, child and history are gone
    expect((await fam(uids["dl.mom@example.com"]).get()).exists).toBe(false);
    expect((await adminDb().doc(`schools/${schoolId}/children/k1`).get()).exists).toBe(false);
    await login("root@example.com");
    expect(await code(call("deleteAccount"))).toBe("functions/failed-precondition");
    await signOut(auth);
    expect(await code(call("deleteAccount"))).toBe("functions/unauthenticated");
  });
});

describe("class devices (shared classroom tablet)", () => {
  let schoolId = "", classA = "", classB = "", dev = { uid: "", email: "", password: "" };
  beforeAll(async () => {
    await login("root@example.com");
    const r = await call<{ schoolId: string; joinCode: string }>("createSchool", { name: "ZŠ Tablet", directorEmail: "cd.dir@example.com" });
    schoolId = r.schoolId;
    await signOut(auth);
    await signUp("cd.dir@example.com", { verified: true });
    await call("claimInvites");
    classA = (await call<{ classId: string }>("createClass", { schoolId, name: "1A" })).classId;
    classB = (await call<{ classId: string }>("createClass", { schoolId, name: "1B" })).classId;
    const db = adminDb();
    for (const [id, classId, className] of [["r1", classA, "1A"], ["r2", classB, "1B"]]) {
      await db.doc(`schools/${schoolId}/pickupRequests/${id}`).set({ childId: "c" + id, childName: "Dieťa " + id, classId, className, status: "scanned", active: true, relation: "mother", requesterName: "X", viewerIds: [] });
    }
  });

  it("only leadership creates a device; classes must exist", async () => {
    await signOut(auth);
    await signUp("cd.parent@example.com", { verified: true });
    expect(await code(call("createClassDevice", { schoolId, name: "Tablet", classIds: [classA] }))).toBe("functions/permission-denied");
    await login("cd.dir@example.com");
    expect(await code(call("createClassDevice", { schoolId, name: "", classIds: [classA] }))).toBe("functions/invalid-argument");
    expect(await code(call("createClassDevice", { schoolId, name: "Tablet", classIds: [] }))).toBe("functions/invalid-argument");
    expect(await code(call("createClassDevice", { schoolId, name: "Tablet", classIds: ["nope"] }))).toBe("functions/not-found");
    dev = await call("createClassDevice", { schoolId, name: "Tablet 1A", classIds: [classA] });
    expect(dev.email).toMatch(/^device-.+@device\.bodyguard\.invalid$/);
    expect(dev.password.length).toBe(12);
  });

  it("the device signs in, sees only its class and any user of it sends the child to the locker", async () => {
    await signOut(auth);
    await signInWithEmailAndPassword(auth, dev.email, dev.password);
    expect(await code(call("markSentToLocker", { schoolId, requestId: "r2" }))).toBe("functions/permission-denied");
    expect(await call("markSentToLocker", { schoolId, requestId: "r1" })).toEqual({ status: "sent_to_locker" });
    expect(await code(call("createClassDevice", { schoolId, name: "x", classIds: [classA] }))).toBe("functions/permission-denied");
    expect(await code(call("confirmHandover", { schoolId, requestId: "r1" }))).toBe("functions/permission-denied");
    const r1 = (await adminDb().doc(`schools/${schoolId}/pickupRequests/r1`).get()).data()!;
    expect(r1.sentToLockerBy).toBe(dev.uid);
  });

  it("a child in the locker room can be taken back into the class, but not after the gate handed it over", async () => {
    expect(await code(call("returnToClass", { schoolId, requestId: "r2" }))).toBe("functions/permission-denied"); // other class
    expect(await call("returnToClass", { schoolId, requestId: "r1" })).toEqual({ status: "scanned" });
    const back = (await adminDb().doc(`schools/${schoolId}/pickupRequests/r1`).get()).data()!;
    expect(back).toMatchObject({ status: "scanned", active: true, returnedToClassBy: dev.uid });
    expect(back.sentToLockerAt).toBeUndefined();
    expect(await code(call("returnToClass", { schoolId, requestId: "r1" }))).toBe("functions/failed-precondition"); // waiting again, not in the locker room
    expect(await call("markSentToLocker", { schoolId, requestId: "r1" })).toEqual({ status: "sent_to_locker" });
    await adminDb().doc(`schools/${schoolId}/pickupRequests/r1`).update({ status: "handed_over", active: false });
    expect(await code(call("returnToClass", { schoolId, requestId: "r1" }))).toBe("functions/failed-precondition");
    await adminDb().doc(`schools/${schoolId}/pickupRequests/r1`).update({ status: "sent_to_locker", active: true }); // restore for the following tests
  });

  it("classes can be changed, the password reset signs the device out, removal deletes the account", async () => {
    await login("cd.dir@example.com");
    expect(await code(call("setClassDeviceClasses", { schoolId, uid: dev.uid, classIds: [] }))).toBe("functions/invalid-argument");
    await call("setClassDeviceClasses", { schoolId, uid: dev.uid, classIds: [classA, classB] });
    expect((await adminDb().doc(`schools/${schoolId}/members/${dev.uid}`).get()).data()!.classIds).toEqual([classA, classB]);
    expect(await code(call("changeMemberRole", { schoolId, uid: dev.uid, role: "teacher" }))).toBe("functions/failed-precondition");
    const reset = await call<{ email: string; password: string }>("resetClassDevicePassword", { schoolId, uid: dev.uid });
    expect(reset.email).toBe(dev.email);
    expect(reset.password).not.toBe(dev.password);
    await signOut(auth);
    await expect(signInWithEmailAndPassword(auth, dev.email, dev.password)).rejects.toBeTruthy();
    await signInWithEmailAndPassword(auth, dev.email, reset.password);
    expect(await call("markSentToLocker", { schoolId, requestId: "r2" })).toEqual({ status: "sent_to_locker" });
    await login("cd.dir@example.com");
    await call("removeMember", { schoolId, uid: dev.uid });
    await expect(adminAuth().getUser(dev.uid)).rejects.toBeTruthy();
    expect((await adminDb().doc(`schools/${schoolId}/members/${dev.uid}`).get()).exists).toBe(false);
    expect((await adminDb().doc(`users/${dev.uid}`).get()).exists).toBe(false);
  });
});

describe("QR reader devices (ESP32)", () => {
  const URL_ = `http://127.0.0.1:5001/${PROJECT}/europe-west1/scanPickupToken`;
  const post = (key: string | null, body: unknown, raw = false) =>
    fetch(URL_, { method: "POST", headers: { "Content-Type": raw ? "text/plain" : "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: raw ? String(body) : JSON.stringify(body) })
      .then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  let schoolId = "", classA = "", childId = "", reader = { readerId: "", key: "" };
  const pickup = async () => {
    await login("rd.parent@example.com");
    return call<{ code: string; batchId: string }>("createPickup", { schoolId, childIds: [childId] });
  };
  beforeAll(async () => {
    await login("root@example.com");
    const r = await call<{ schoolId: string; joinCode: string }>("createSchool", { name: "ZŠ Čítačka", directorEmail: "rd.dir@example.com" });
    schoolId = r.schoolId;
    await signOut(auth);
    await signUp("rd.dir@example.com", { verified: true });
    await call("claimInvites");
    classA = (await call<{ classId: string }>("createClass", { schoolId, name: "4A" })).classId;
    await signOut(auth);
    const pUid = await signUp("rd.parent@example.com", { verified: true });
    await adminDb().doc(`users/${pUid}`).set({ relation: "mother" }, { merge: true });
    await call("requestJoin", { code: r.joinCode });
    await login("rd.dir@example.com");
    await call("reviewMember", { schoolId, uid: pUid, decision: "approve", role: "parent" });
    await login("rd.parent@example.com");
    childId = (await call<{ childId: string }>("addChild", { schoolId, firstName: "Mia", lastName: "R.", classId: classA })).childId;
    await login("rd.dir@example.com");
    await call("reviewChild", { schoolId, childId, decision: "approve" });
  });

  it("only leadership manages readers", async () => {
    await login("rd.parent@example.com");
    expect(await code(call("createReader", { schoolId, name: "Brána" }))).toBe("functions/permission-denied");
    await login("rd.dir@example.com");
    expect(await code(call("createReader", { schoolId, name: "" }))).toBe("functions/invalid-argument");
    reader = await call("createReader", { schoolId, name: "Hlavný vchod" });
    expect(reader.key).toMatch(/^bgr1\./);
    const secrets = await adminDb().doc(`schools/${schoolId}/readerSecrets/${reader.readerId}`).get();
    expect(JSON.stringify(secrets.data())).not.toContain(reader.key.split(".")[3]); // only the hash is stored
  });

  it("rejects a missing, malformed or wrong key and other methods", async () => {
    expect((await post(null, { code: "x" })).status).toBe(401);
    expect((await post("bgr1.a.b.c", { code: "x" })).status).toBe(401);
    expect((await post(reader.key.slice(0, -2) + "xx", { code: "x" })).status).toBe(401);
    const get = await fetch(URL_, { method: "GET", headers: { Authorization: `Bearer ${reader.key}` } });
    expect(get.status).toBe(405);
  });

  it("heartbeat, then a scan opens the request once; used, unknown and expired codes are told apart", async () => {
    expect(await post(reader.key, { ping: true })).toMatchObject({ status: 200, body: { result: "pong" } });
    expect((await adminDb().doc(`schools/${schoolId}/readers/${reader.readerId}`).get()).data()!.lastSeenAt).toBeTruthy();

    const q = await pickup();
    const ok = await post(reader.key, { code: q.code });
    expect(ok).toMatchObject({ status: 200, body: { result: "ok", led: "green", children: ["Mia R."], classes: ["4A"] } });
    const reqs = await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("batchId", "==", q.batchId).get();
    expect(reqs.docs[0].data()).toMatchObject({ status: "scanned", scannedBy: `reader:${reader.readerId}` });
    expect(await post(reader.key, { code: q.code })).toMatchObject({ status: 200, body: { result: "used", led: "red" } });
    expect((await post(reader.key, { code: "bg1.nope.nope.nope" })).body.result).toBe("unknown");
    expect((await post(reader.key, "zzzzzzzzzzzzzzzzzzzz", true)).body.result).toBe("unknown");
    expect((await post(reader.key, {})).body.result).toBe("unknown");

    // plain-text body works too (simple devices) and an expired code is reported as expired
    await login("rd.dir@example.com");
    await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("batchId", "==", q.batchId).get().then((s) => Promise.all(s.docs.map((d) => d.ref.update({ status: "handed_over", active: false }))));
    const q2 = await pickup();
    await adminDb().doc(`schools/${schoolId}/pickupSecrets/${q2.batchId}`).update({ expiresAt: new Date(Date.now() - 1000) });
    expect((await post(reader.key, q2.code, true)).body.result).toBe("expired");
  });

  it("a reader serves its own school only", async () => {
    await login("root@example.com");
    const other = await call<{ schoolId: string }>("createSchool", { name: "ZŠ Iná", directorEmail: "rd.other@example.com" });
    await signOut(auth);
    await signUp("rd.other@example.com", { verified: true });
    await call("claimInvites");
    const foreign = await call<{ key: string }>("createReader", { schoolId: other.schoolId, name: "Cudzia" });
    const q = await (async () => { await login("rd.parent@example.com"); await adminDb().collection(`schools/${schoolId}/pickupRequests`).get().then((s) => Promise.all(s.docs.map((d) => d.ref.update({ status: "handed_over", active: false })))); return call<{ code: string }>("createPickup", { schoolId, childIds: [childId] }); })();
    expect((await post(foreign.key, { code: q.code })).body.result).toBe("unknown");
    expect((await post(reader.key, { code: q.code })).body.result).toBe("ok");
  });

  it("rotating the key invalidates the old one; deleting the reader blocks it; leadership of another school cannot touch it", async () => {
    await login("rd.dir@example.com");
    const { key } = await call<{ key: string }>("rotateReaderKey", { schoolId, readerId: reader.readerId });
    expect((await post(reader.key, { ping: true })).status).toBe(401);
    expect((await post(key, { ping: true })).status).toBe(200);
    await login("rd.other@example.com");
    expect(await code(call("deleteReader", { schoolId, readerId: reader.readerId }))).toBe("functions/permission-denied");
    await login("rd.dir@example.com");
    await call("deleteReader", { schoolId, readerId: reader.readerId });
    expect((await post(key, { ping: true })).status).toBe(401);
  });

  it("rate-limits a reader", async () => {
    await login("rd.dir@example.com");
    const r = await call<{ key: string }>("createReader", { schoolId, name: "Rýchla" });
    let last = 200;
    for (let i = 0; i < 62; i++) last = (await post(r.key, { ping: true })).status;
    expect(last).toBe(429);
  });
});

describe("chips (RFID tap on the reader)", () => {
  const URL_ = `http://127.0.0.1:5001/${PROJECT}/europe-west1/scanPickupToken`;
  const tap = (key: string, chip: string) =>
    fetch(URL_, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify({ chip }) })
      .then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  let schoolId = "", classA = "", classB = "", miaId = "", tomId = "", annaId = "";
  let auto = { readerId: "", key: "" }, classReader = { readerId: "", key: "" }, gateReader = { readerId: "", key: "" };
  const requestFor = async (childId: string) => {
    await login("ch.parent@example.com");
    await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", childId).where("active", "==", true).get()
      .then((s) => Promise.all(s.docs.map((d) => d.ref.update({ status: "handed_over", active: false }))));
    const q = await call<{ code: string }>("createPickup", { schoolId, childIds: [childId] });
    await login("ch.dir@example.com");
    await call("scanPickup", { schoolId, code: q.code });
  };
  const status = async (childId: string) => {
    const s = await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", childId).get();
    return s.docs.map((d) => d.data()).sort((a, b) => b.requestedAt.toMillis() - a.requestedAt.toMillis())[0];
  };

  beforeAll(async () => {
    await login("root@example.com");
    const r = await call<{ schoolId: string; joinCode: string }>("createSchool", { name: "ZŠ Čipy", directorEmail: "ch.dir@example.com" });
    schoolId = r.schoolId;
    await signOut(auth);
    await signUp("ch.dir@example.com", { verified: true });
    await call("claimInvites");
    classA = (await call<{ classId: string }>("createClass", { schoolId, name: "5A" })).classId;
    classB = (await call<{ classId: string }>("createClass", { schoolId, name: "5B" })).classId;
    const uids: Record<string, string> = {};
    for (const e of ["ch.teachera@example.com", "ch.teacherb@example.com", "ch.parent@example.com"]) {
      await signOut(auth);
      uids[e] = await signUp(e, { verified: true });
      if (e.includes("parent")) await adminDb().doc(`users/${uids[e]}`).set({ relation: "mother" }, { merge: true });
      await call("requestJoin", { code: r.joinCode });
    }
    await login("ch.dir@example.com");
    await call("reviewMember", { schoolId, uid: uids["ch.teachera@example.com"], decision: "approve", role: "teacher" });
    await call("reviewMember", { schoolId, uid: uids["ch.teacherb@example.com"], decision: "approve", role: "teacher" });
    await call("reviewMember", { schoolId, uid: uids["ch.parent@example.com"], decision: "approve", role: "parent" });
    await call("assignTeacher", { schoolId, classId: classA, uid: uids["ch.teachera@example.com"], assigned: true });
    await call("assignTeacher", { schoolId, classId: classB, uid: uids["ch.teacherb@example.com"], assigned: true });
    await login("ch.parent@example.com");
    miaId = (await call<{ childId: string }>("addChild", { schoolId, firstName: "Mia", lastName: "Č.", classId: classA })).childId;
    tomId = (await call<{ childId: string }>("addChild", { schoolId, firstName: "Tom", lastName: "Č.", classId: classA })).childId;
    annaId = (await call<{ childId: string }>("addChild", { schoolId, firstName: "Anna", lastName: "Č.", classId: classB })).childId;
    await login("ch.dir@example.com");
    for (const id of [miaId, tomId, annaId]) await call("reviewChild", { schoolId, childId: id, decision: "approve" });
    auto = await call("createReader", { schoolId, name: "Auto" });
    classReader = await call("createReader", { schoolId, name: "Trieda", location: "class" });
    gateReader = await call("createReader", { schoolId, name: "Vrátnica", location: "gate" });
  });

  it("assigns a chip: leadership and the class teacher only, number is normalised and unique", async () => {
    await login("ch.parent@example.com");
    expect(await code(call("assignChip", { schoolId, childId: miaId, chip: "4957158" }))).toBe("functions/permission-denied");
    await login("ch.teacherb@example.com");
    expect(await code(call("assignChip", { schoolId, childId: miaId, chip: "4957158" }))).toBe("functions/permission-denied");
    await login("ch.teachera@example.com");
    expect(await code(call("assignChip", { schoolId, childId: miaId, chip: "ab" }))).toBe("functions/invalid-argument");
    expect(await code(call("assignChip", { schoolId, childId: miaId, chip: "0004957158" }))).toBe("ok");
    expect((await adminDb().doc(`schools/${schoolId}/chips/4957158`).get()).data()).toMatchObject({ childId: miaId, className: "5A" });
    expect((await adminDb().doc(`schools/${schoolId}/children/${miaId}`).get()).data()?.chip).toBe("4957158");
    expect(await code(call("assignChip", { schoolId, childId: tomId, chip: "4957158" }))).toBe("functions/already-exists");
    // replacing a child's chip frees the old number
    await login("ch.dir@example.com");
    await call("assignChip", { schoolId, childId: miaId, chip: "12671954" });
    expect((await adminDb().doc(`schools/${schoolId}/chips/4957158`).get()).exists).toBe(false);
    expect(await code(call("assignChip", { schoolId, childId: tomId, chip: "4957158" }))).toBe("ok");
    await call("assignChip", { schoolId, childId: annaId, chip: "777888" });
    await login("ch.teacherb@example.com");
    expect(await code(call("removeChip", { schoolId, childId: tomId }))).toBe("functions/permission-denied");
    await login("ch.teachera@example.com");
    await call("removeChip", { schoolId, childId: tomId });
    expect((await adminDb().doc(`schools/${schoolId}/chips/4957158`).get()).exists).toBe(false);
    expect((await adminDb().doc(`schools/${schoolId}/children/${tomId}`).get()).data()?.chip).toBeUndefined();
  });

  it("auto reader: first tap = left the class, second tap = passed the gate", async () => {
    expect((await tap(auto.key, "99999999")).body.result).toBe("unknown_chip");
    expect((await tap(auto.key, "12671954")).body).toMatchObject({ result: "no_request", led: "red" });
    await requestFor(miaId);
    expect((await tap(auto.key, "0012671954")).body).toMatchObject({ result: "sent_to_locker", led: "green", children: ["Mia Č."] });
    expect(await status(miaId)).toMatchObject({ status: "sent_to_locker", active: true, viaChip: true });
    expect((await tap(auto.key, "12671954")).body.result).toBe("duplicate"); // double tap right away
    const sentAgo = (ms: number) => adminDb().collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", miaId).get()
      .then((s) => Promise.all(s.docs.map((d) => d.ref.update({ sentToLockerAt: new Date(Date.now() - ms) }))));
    await sentAgo(6000);
    expect((await tap(auto.key, "12671954")).body.result).toBe("duplicate"); // still inside the 10 s gap
    await sentAgo(11000);
    expect((await tap(auto.key, "12671954")).body).toMatchObject({ result: "handed_over", led: "green" });
    expect(await status(miaId)).toMatchObject({ status: "handed_over", active: false, viaChip: true });
    expect((await tap(auto.key, "12671954")).body.result).toBe("no_request");
  });

  it("class reader only sends to the locker room, gate reader only hands over", async () => {
    await requestFor(miaId);
    expect((await tap(gateReader.key, "12671954")).body.result).toBe("handed_over"); // gate may hand over straight away
    await requestFor(miaId);
    expect((await tap(classReader.key, "12671954")).body.result).toBe("sent_to_locker");
    expect((await tap(classReader.key, "12671954")).body.result).toBe("duplicate"); // class tap never hands over
    expect((await status(miaId)).status).toBe("sent_to_locker");
  });

  it("a chip of another school is unknown", async () => {
    await login("root@example.com");
    const other = await call<{ schoolId: string }>("createSchool", { name: "ZŠ Cudzia", directorEmail: "ch.other@example.com" });
    await signOut(auth);
    await signUp("ch.other@example.com", { verified: true });
    await call("claimInvites");
    const foreign = await call<{ key: string }>("createReader", { schoolId: other.schoolId, name: "Cudzia" });
    expect((await tap(foreign.key, "12671954")).body.result).toBe("unknown_chip");
  });

  it("advance request in two-step mode is not handed over by chip until the parent is at the gate", async () => {
    await login("ch.dir@example.com");
    await call("updatePickupSettings", { schoolId, advancePickup: "qr", advanceMinutes: 30 });
    await login("ch.parent@example.com");
    await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("active", "==", true).get().then((s) => Promise.all(s.docs.map((d) => d.ref.update({ status: "handed_over", active: false }))));
    await call("announcePickup", { schoolId, childIds: [annaId] });
    await login("ch.teacherb@example.com");
    const req = (await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", annaId).where("active", "==", true).get()).docs[0];
    await call("markSentToLocker", { schoolId, requestId: req.id });
    expect((await tap(gateReader.key, "777888")).body).toMatchObject({ result: "parent_not_verified", led: "red" });
    expect((await status(annaId)).active).toBe(true);
  });

  it("presence tracking: chip checks the child in, parents can request only present children", async () => {
    await login("ch.dir@example.com");
    await call("updatePickupSettings", { schoolId, advancePickup: "off", advanceMinutes: 30, presenceTracking: true });
    await login("ch.parent@example.com");
    const zoeId = (await call<{ childId: string }>("addChild", { schoolId, firstName: "Zoe", lastName: "Č.", classId: classA })).childId;
    await login("ch.dir@example.com");
    await call("reviewChild", { schoolId, childId: zoeId, decision: "approve" });
    await call("assignChip", { schoolId, childId: zoeId, chip: "5551234" });
    const presentAt = async () => (await adminDb().doc(`schools/${schoolId}/children/${zoeId}`).get()).data()?.presentAt;

    // Not in the class yet: the parent cannot request the child.
    await login("ch.parent@example.com");
    expect(await msg(call("createPickup", { schoolId, childIds: [zoeId] }))).toBe("child_not_present");

    // The gate reader never checks a child in; the auto reader does.
    expect((await tap(gateReader.key, "5551234")).body.result).toBe("no_request");
    expect(await presentAt()).toBeUndefined();
    expect((await tap(auto.key, "5551234")).body).toMatchObject({ result: "checked_in", led: "green", children: ["Zoe Č."] });
    expect(await presentAt()).toBeDefined();
    expect((await tap(auto.key, "5551234")).body.result).toBe("duplicate"); // accidental double read
    await adminDb().doc(`schools/${schoolId}/children/${zoeId}`).update({ presentAt: new Date(Date.now() - 11_000) });
    expect((await tap(auto.key, "5551234")).body.result).toBe("no_request"); // present without a request: ignored

    // Present: the pickup works, the chip then sends the child to the locker room and the gate hands it over.
    const q = await call<{ code: string }>("createPickup", { schoolId, childIds: [zoeId] });
    await login("ch.dir@example.com");
    await call("scanPickup", { schoolId, code: q.code });
    expect((await tap(auto.key, "5551234")).body.result).toBe("sent_to_locker");
    expect(await presentAt()).toBeDefined();
    await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", zoeId).get()
      .then((x) => Promise.all(x.docs.map((d) => d.ref.update({ sentToLockerAt: new Date(Date.now() - 11_000) }))));
    expect((await tap(auto.key, "5551234")).body.result).toBe("handed_over");
    expect(await presentAt()).toBeUndefined(); // left the school
    await login("ch.parent@example.com");
    expect(await msg(call("createPickup", { schoolId, childIds: [zoeId] }))).toBe("child_not_present");
  });

  it("presence tracking: setPresence permissions, returnToClass marks present, midnight expiry, off = old behaviour", async () => {
    const zoe = (await adminDb().collection(`schools/${schoolId}/children`).where("firstName", "==", "Zoe").get()).docs[0];
    const mark = (present: boolean) => call("setPresence", { schoolId, childId: zoe.id, present });
    await login("ch.parent@example.com");
    expect(await code(mark(true))).toBe("functions/permission-denied");
    await login("ch.teacherb@example.com"); // teaches another class
    expect(await code(mark(true))).toBe("functions/permission-denied");
    await login("ch.teachera@example.com");
    await mark(true);
    expect((await zoe.ref.get()).data()?.presentAt).toBeDefined();
    await mark(false);
    expect((await zoe.ref.get()).data()?.presentAt).toBeUndefined();

    // A mark from yesterday has expired.
    await zoe.ref.update({ presentAt: new Date(Date.now() - 36 * 3600_000) });
    await login("ch.parent@example.com");
    expect(await msg(call("createPickup", { schoolId, childIds: [zoe.id] }))).toBe("child_not_present");

    // Switched off: the old behaviour (no check needed).
    await login("ch.dir@example.com");
    await call("updatePickupSettings", { schoolId, advancePickup: "off", advanceMinutes: 30, presenceTracking: false });
    await login("ch.parent@example.com");
    const q = await call<{ code: string }>("createPickup", { schoolId, childIds: [zoe.id] });
    expect(q.code).toBeTruthy();
    await login("ch.dir@example.com");
    await call("scanPickup", { schoolId, code: q.code });
    await call("updatePickupSettings", { schoolId, advancePickup: "off", advanceMinutes: 30, presenceTracking: true });

    // Returning the child from the locker room to the class marks it present again.
    await login("ch.teachera@example.com");
    const req = (await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", zoe.id).where("active", "==", true).get()).docs[0];
    await call("markSentToLocker", { schoolId, requestId: req.id });
    await call("returnToClass", { schoolId, requestId: req.id });
    expect((await zoe.ref.get()).data()?.presentAt).toBeDefined();
  });

  it("pickup from a set time: too early is refused for normal and advance requests, settings are validated", async () => {
    await login("ch.dir@example.com");
    await call("updatePickupSettings", { schoolId, advancePickup: "gate", advanceMinutes: 30, presenceTracking: false });
    expect(await code(call("updatePickupSettings", { schoolId, advancePickup: "gate", advanceMinutes: 30, pickupFromTime: "25:99" }))).toBe("functions/invalid-argument");
    expect(await code(call("updatePickupSettings", { schoolId, advancePickup: "gate", advanceMinutes: 30, pickupFromEnabled: "yes" }))).toBe("functions/invalid-argument");
    const miaId2 = miaId;
    // 23:59 is not reached yet (unless the test runs in the last minute of the day), so the request is too early.
    await call("updatePickupSettings", { schoolId, advancePickup: "gate", advanceMinutes: 30, pickupFromEnabled: true, pickupFromTime: "23:59" });
    await login("ch.parent@example.com");
    await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("active", "==", true).get().then((x) => Promise.all(x.docs.map((d) => d.ref.update({ status: "handed_over", active: false }))));
    expect(await msg(call("createPickup", { schoolId, childIds: [miaId2] }))).toBe("too_early");
    expect(await msg(call("announcePickup", { schoolId, childIds: [miaId2] }))).toBe("too_early");
    // 00:00 has always been reached; switched off also lets the request through.
    await login("ch.dir@example.com");
    await call("updatePickupSettings", { schoolId, advancePickup: "gate", advanceMinutes: 30, pickupFromEnabled: true, pickupFromTime: "00:00" });
    await login("ch.parent@example.com");
    expect((await call<{ code: string }>("createPickup", { schoolId, childIds: [miaId2] })).code).toBeTruthy();
    await login("ch.dir@example.com");
    await call("updatePickupSettings", { schoolId, advancePickup: "gate", advanceMinutes: 30, pickupFromEnabled: false, pickupFromTime: "23:59" });
    await login("ch.parent@example.com");
    await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", miaId2).get().then((x) => Promise.all(x.docs.map((d) => d.ref.update({ status: "cancelled", active: false }))));
    expect(await msg(call("announcePickup", { schoolId, childIds: [miaId2] }))).toBe("ok");
  });
});

describe("deleting a child", () => {
  let schoolId = "", classA = "", miaId = "", tomId = "", familyId = "";
  const exists = async (path: string) => (await adminDb().doc(path).get()).exists;

  beforeAll(async () => {
    await login("root@example.com");
    const r = await call<{ schoolId: string; joinCode: string }>("createSchool", { name: "ZŠ Mazanie", directorEmail: "dc.dir@example.com" });
    schoolId = r.schoolId;
    await signOut(auth);
    await signUp("dc.dir@example.com", { verified: true });
    await call("claimInvites");
    classA = (await call<{ classId: string }>("createClass", { schoolId, name: "2A" })).classId;
    const uids: Record<string, string> = {};
    for (const e of ["dc.parent@example.com", "dc.other@example.com"]) {
      await signOut(auth);
      uids[e] = await signUp(e, { verified: true });
      await adminDb().doc(`users/${uids[e]}`).set({ relation: "mother" }, { merge: true });
      await call("requestJoin", { code: r.joinCode });
    }
    await login("dc.dir@example.com");
    for (const e of Object.keys(uids)) await call("reviewMember", { schoolId, uid: uids[e], decision: "approve", role: "parent" });
    await login("dc.parent@example.com");
    miaId = (await call<{ childId: string }>("addChild", { schoolId, firstName: "Mia", lastName: "Mazaná", classId: classA })).childId;
    tomId = (await call<{ childId: string }>("addChild", { schoolId, firstName: "Tom", lastName: "Mazaný", classId: classA })).childId;
    await login("dc.dir@example.com");
    for (const id of [miaId, tomId]) await call("reviewChild", { schoolId, childId: id, decision: "approve" });
    familyId = (await adminDb().doc(`schools/${schoolId}/children/${miaId}`).get()).data()!.familyId;
    await call("assignChip", { schoolId, childId: miaId, chip: "4957158" });
    await login("dc.parent@example.com");
    await call("createPickup", { schoolId, childIds: [miaId, tomId] });
  });

  it("needs the typed name and a guardian", async () => {
    await login("dc.parent@example.com");
    expect(await code(call("deleteChild", { schoolId, childId: miaId, confirmName: "Mia" }))).toBe("functions/invalid-argument");
    await login("dc.other@example.com");
    expect(await code(call("deleteChild", { schoolId, childId: miaId, confirmName: "Mia Mazaná" }))).toBe("functions/permission-denied");
    expect(await exists(`schools/${schoolId}/children/${miaId}`)).toBe(true);
  });

  it("deletes the child with its chip and pickup history, keeps the family while it has another child", async () => {
    await login("dc.parent@example.com");
    expect(await code(call("deleteChild", { schoolId, childId: miaId, confirmName: "  mia   MAZANÁ " }))).toBe("ok");
    expect(await exists(`schools/${schoolId}/children/${miaId}`)).toBe(false);
    expect(await exists(`schools/${schoolId}/chips/4957158`)).toBe(false);
    expect((await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", miaId).get()).size).toBe(0);
    expect((await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", tomId).get()).size).toBe(1);
    // the QR batch still holds Tom, so its secret stays
    const tomReq = (await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", tomId).get()).docs[0].data();
    expect(await exists(`schools/${schoolId}/pickupSecrets/${tomReq.batchId}`)).toBe(true);
    const fam = (await adminDb().doc(`schools/${schoolId}/families/${familyId}`).get()).data()!;
    expect(fam.childIds).toEqual([tomId]);
  });

  it("deleting the last child deletes the family and the QR secrets", async () => {
    await login("dc.parent@example.com");
    const tomReq = (await adminDb().collection(`schools/${schoolId}/pickupRequests`).where("childId", "==", tomId).get()).docs[0].data();
    expect(await code(call("deleteChild", { schoolId, childId: tomId, confirmName: "Tom Mazaný" }))).toBe("ok");
    expect(await exists(`schools/${schoolId}/children/${tomId}`)).toBe(false);
    expect(await exists(`schools/${schoolId}/families/${familyId}`)).toBe(false);
    expect(await exists(`schools/${schoolId}/pickupSecrets/${tomReq.batchId}`)).toBe(false);
    expect((await adminDb().collection(`schools/${schoolId}/pickupRequests`).get()).size).toBe(0);
    const audit = await adminDb().collection(`schools/${schoolId}/auditLog`).where("action", "==", "child.deleted").get();
    expect(audit.size).toBe(2);
    expect(JSON.stringify(audit.docs.map((d) => d.data()))).not.toMatch(/Mia|Tom|Maza/);
  });
});

describe("auth e-mails (Resend)", () => {
  it("password reset does not reveal whether an account exists and validates the address", async () => {
    await signOut(auth);
    expect(await code(call("sendPasswordReset", { email: "nobody-here@example.com", lang: "en" }))).toBe("ok");
    expect(await code(call("sendPasswordReset", { email: "not-an-email" }))).toBe("functions/invalid-argument");
    expect(await code(call("sendPasswordReset", {}))).toBe("functions/invalid-argument");
  });

  it("verification e-mail needs sign-in and reports a missing mail key so the app can fall back", async () => {
    await signOut(auth);
    expect(await code(call("sendVerificationEmail", { lang: "sk" }))).toBe("functions/unauthenticated");
    await signUp("unverified-mail@example.com");
    expect(await code(call("sendVerificationEmail", { lang: "uk" }))).toBe("functions/failed-precondition");
  });
});

describe("rate limits", () => {
  it("limits password-reset requests per client address", async () => {
    await signOut(auth);
    const results: string[] = [];
    for (let i = 0; i < 12; i++) results.push(await code(call("sendPasswordReset", { email: `flood-${i}@example.com`, lang: "sk" })));
    expect(results.slice(0, 5).every((r) => r === "ok")).toBe(true);
    expect(results).toContain("functions/resource-exhausted");
  });

  it("limits scanPickup per signed-in user", async () => {
    await signUp("scan-flood@example.com", { verified: true });
    const results: string[] = [];
    for (let i = 0; i < 64; i++) results.push(await code(call("scanPickup", { code: "short" })));
    expect(results[0]).toBe("functions/invalid-argument");
    expect(results.at(-1)).toBe("functions/resource-exhausted");
  });

  it("limits createPickup per signed-in user", async () => {
    await signUp("create-flood@example.com", { verified: true });
    const results: string[] = [];
    for (let i = 0; i < 24; i++) results.push(await code(call("createPickup", { schoolId: "x", childIds: [] })));
    expect(results[0]).toBe("functions/invalid-argument");
    expect(results.at(-1)).toBe("functions/resource-exhausted");
  });

  // Keep this last: it blocks the test machine's address for readers for a few minutes.
  it("blocks an address after repeated wrong reader keys, even before the key is checked", async () => {
    const url = `http://127.0.0.1:5001/${PROJECT}/europe-west1/scanPickupToken`;
    const post = (key: string) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify({ ping: true }) }).then((r) => r.status);
    const statuses: number[] = [];
    for (let i = 0; i < 24; i++) statuses.push(await post("bgr1.nope.nope.nope"));
    expect(statuses[0]).toBe(401);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe("pickup report", () => {
  let schoolId = "", classA = "", classB = "";
  const uids: Record<string, string> = {};
  const day = (iso: string) => Timestamp.fromDate(new Date(iso));
  const seed = async (id: string, f: Record<string, unknown>) => adminDb().doc(`schools/${schoolId}/pickupRequests/${id}`).set({
    childId: id, childName: `Dieťa ${id}`, classId: classA, className: "2A", requestedBy: "parentX", requesterName: "Rodič Test", relation: "mother", viewerIds: [], status: "handed_over", ...f,
  });

  beforeAll(async () => {
    await login("root@example.com");
    const r = await call<{ schoolId: string; joinCode: string }>("createSchool", { name: "ZŠ Report", directorEmail: "rp.dir@example.com" });
    schoolId = r.schoolId;
    await signOut(auth);
    uids["rp.dir@example.com"] = await signUp("rp.dir@example.com", { verified: true });
    await call("claimInvites");
    classA = (await call<{ classId: string }>("createClass", { schoolId, name: "2A" })).classId;
    classB = (await call<{ classId: string }>("createClass", { schoolId, name: "2B" })).classId;
    for (const [email, role] of [["rp.ta@example.com", "teacher"], ["rp.tb@example.com", "teacher"], ["rp.gate@example.com", "gate"], ["rp.parent@example.com", "parent"]]) {
      await signOut(auth);
      uids[email] = await signUp(email, { verified: true });
      await call("requestJoin", { code: r.joinCode });
      await login("rp.dir@example.com");
      await call("reviewMember", { schoolId, uid: uids[email], decision: "approve", role });
    }
    await call("assignTeacher", { schoolId, classId: classA, uid: uids["rp.ta@example.com"], assigned: true });
    await call("assignTeacher", { schoolId, classId: classB, uid: uids["rp.tb@example.com"], assigned: true });
    // request 1: the whole flow in 2A on 21 Dec; request 2: another class (2B) the same day; request 3: outside the period
    await seed("r1", {
      requestedAt: day("2026-12-21T12:00:00Z"), scannedAt: day("2026-12-21T12:01:00Z"), scannedBy: "reader:rd1", sentToLockerAt: day("2026-12-21T12:03:00Z"), sentToLockerBy: uids["rp.ta@example.com"],
      handedOverAt: day("2026-12-21T12:08:00Z"), handedOverBy: uids["rp.gate@example.com"], teacherUnconfirmed: false, receivedConfirmedAt: day("2026-12-21T12:09:00Z"), viaChip: false,
    });
    await seed("r2", { classId: classB, className: "2B", requestedAt: day("2026-12-21T13:00:00Z"), scannedAt: day("2026-12-21T13:01:00Z"), handedOverAt: day("2026-12-21T13:05:00Z"), handedOverBy: uids["rp.gate@example.com"], teacherUnconfirmed: true });
    await seed("r3", { requestedAt: day("2026-12-30T12:00:00Z"), status: "cancelled" });
    await adminDb().doc(`schools/${schoolId}/readers/rd1`).set({ name: "Čítačka vrátnica" });
  });

  it("the director sees every class of the period with the names of who did what", async () => {
    await login("rp.dir@example.com");
    const r = await call<{ rows: any[]; truncated: boolean }>("getPickupReport", { schoolId, from: "2026-12-21", to: "2026-12-27" });
    expect(r.truncated).toBe(false);
    expect(r.rows.map((x) => x.id)).toEqual(["r1", "r2"]); // r3 (30 Dec) is outside, in time order
    expect(r.rows[0]).toMatchObject({ childName: "Dieťa r1", className: "2A", scannedBy: "Čítačka vrátnica", sentBy: "rp.ta@example.com", handedBy: "rp.gate@example.com", teacherUnconfirmed: false });
    expect(r.rows[0].receivedAtMs).toBeTruthy();
    expect(r.rows[1]).toMatchObject({ teacherUnconfirmed: true, receivedAtMs: null, sentBy: "" });
    const all = await call<{ rows: any[] }>("getPickupReport", { schoolId, from: "2026-12-21", to: "2026-12-31" });
    expect(all.rows.map((x) => x.id)).toEqual(["r1", "r2", "r3"]);
    const one = await call<{ rows: any[] }>("getPickupReport", { schoolId, from: "2026-12-21", to: "2026-12-31", classId: classB });
    expect(one.rows.map((x) => x.id)).toEqual(["r2"]);
  });

  it("a teacher sees only the own class, the gate and parents see nothing, a stranger is refused", async () => {
    await login("rp.ta@example.com");
    const a = await call<{ rows: any[] }>("getPickupReport", { schoolId, from: "2026-12-21", to: "2026-12-31" });
    expect(a.rows.map((x) => x.id)).toEqual(["r1", "r3"]);
    expect(await code(call("getPickupReport", { schoolId, from: "2026-12-21", to: "2026-12-31", classId: classB }))).toBe("functions/permission-denied");
    await login("rp.tb@example.com");
    expect((await call<{ rows: any[] }>("getPickupReport", { schoolId, from: "2026-12-21", to: "2026-12-31" })).rows.map((x) => x.id)).toEqual(["r2"]);
    for (const e of ["rp.gate@example.com", "rp.parent@example.com", "root2@example.com"]) {
      if (e === "root2@example.com") { await signOut(auth); await signUp(e, { verified: true }); } else await login(e);
      expect(await code(call("getPickupReport", { schoolId, from: "2026-12-21", to: "2026-12-31" }))).toBe("functions/permission-denied");
    }
    await signOut(auth);
    expect(await code(call("getPickupReport", { schoolId, from: "2026-12-21", to: "2026-12-31" }))).toBe("functions/unauthenticated");
  });

  it("validates the period", async () => {
    await login("rp.dir@example.com");
    for (const bad of [{ from: "21.12.2026", to: "2026-12-27" }, { from: "2026-12-27", to: "2026-12-21" }, { from: "2025-01-01", to: "2026-12-31" }, { from: "2026-12-21" }]) {
      expect(await code(call("getPickupReport", { schoolId, ...bad }))).toBe("functions/invalid-argument");
    }
  });

  it("records who is on duty in a class and shows it on the requests of that time", async () => {
    await login("rp.ta@example.com");
    expect(await code(call("recordDuty", { schoolId, classIds: [classB] }))).toBe("functions/permission-denied");
    expect(await code(call("recordDuty", { schoolId, classIds: [] }))).toBe("functions/invalid-argument");
    expect(await call("recordDuty", { schoolId, classIds: [classA] })).toEqual({ ok: true });
    await call("recordDuty", { schoolId, classIds: [classA] }); // a heartbeat continues the same session
    const sessions = await adminDb().collection(`schools/${schoolId}/dutyLog`).get();
    expect(sessions.docs).toHaveLength(1);
    expect(sessions.docs[0].data()).toMatchObject({ classId: classA, uid: uids["rp.ta@example.com"] });
    await seed("r4", { requestedAt: Timestamp.now(), scannedAt: Timestamp.now(), status: "scanned" });
    await seed("r5", { classId: classB, className: "2B", requestedAt: Timestamp.now(), scannedAt: Timestamp.now(), status: "scanned" });
    await login("rp.dir@example.com");
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bratislava", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); // report days are local days
    const rows = (await call<{ rows: any[] }>("getPickupReport", { schoolId, from: today, to: today })).rows;
    expect(rows.find((x) => x.id === "r4").dutyNames).toEqual(["rp.ta@example.com"]);
    expect(rows.find((x) => x.id === "r5").dutyNames).toEqual([]); // nobody was on duty in 2B
    await login("rp.parent@example.com");
    expect(await code(call("recordDuty", { schoolId, classIds: [classA] }))).toBe("functions/permission-denied");
  });

  it("only leadership saves the weekly report settings, with valid addresses", async () => {
    await login("rp.ta@example.com");
    expect(await code(call("saveReportSettings", { schoolId, enabled: true, recipients: ["a@example.com"] }))).toBe("functions/permission-denied");
    await login("rp.dir@example.com");
    expect(await code(call("saveReportSettings", { schoolId, enabled: true, recipients: ["not-an-email"] }))).toBe("functions/invalid-argument");
    expect(await code(call("saveReportSettings", { schoolId, enabled: true, recipients: [] }))).toBe("functions/invalid-argument");
    expect(await code(call("saveReportSettings", { schoolId, enabled: false, recipients: ["a@x.sk", "b@x.sk", "c@x.sk", "d@x.sk", "e@x.sk", "f@x.sk"] }))).toBe("functions/invalid-argument");
    expect(await call("saveReportSettings", { schoolId, enabled: true, recipients: [" Riaditel@Skola.sk ", "riaditel@skola.sk", "zastupca@skola.sk"], lang: "en" })).toEqual({ enabled: true, recipients: ["riaditel@skola.sk", "zastupca@skola.sk"] });
    expect((await adminDb().doc(`schools/${schoolId}/reportSettings/weekly`).get()).data()).toMatchObject({ enabled: true, lang: "en", updatedBy: uids["rp.dir@example.com"] });
    expect(await call("saveReportSettings", { schoolId, enabled: false, recipients: [] })).toEqual({ enabled: false, recipients: [] }); // switching it off needs no recipient
  });
});
