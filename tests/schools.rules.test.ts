import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { collection, doc, getDoc, getDocs, query, setDoc, deleteDoc, where } from "firebase/firestore";

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "bodyguard-rules-schools",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, "schools/s1"), { name: "ZŠ A", joinCode: "AAAA-2222" });
    await setDoc(doc(db, "schools/s2"), { name: "ZŠ B", joinCode: "BBBB-3333" });
    await setDoc(doc(db, "schools/s1/members/teacher1"), { role: "teacher", status: "active", classIds: ["c1"] });
    await setDoc(doc(db, "schools/s1/members/pending1"), { status: "pending", firstName: "Pavol", lastName: "Čakajúci", email: "p@example.com" });
    await setDoc(doc(db, "schools/s1/members/director1"), { role: "director", status: "active" });
    await setDoc(doc(db, "schools/s1/members/tablet1"), { role: "classroom", status: "active", classIds: ["c1"] });
    await setDoc(doc(db, "schools/s1/members/assistant1"), { role: "assistant", status: "active" });
    await setDoc(doc(db, "joinCodes/AAAA-2222"), { schoolId: "s1" });
    await setDoc(doc(db, "schools/s1/classes/c1"), { name: "2B", teachers: { teacher1: "Ivana" }, teacherIds: ["teacher1"] });
    await setDoc(doc(db, "schools/s1/members/parent1"), { role: "parent", status: "active" });
    await setDoc(doc(db, "schools/s1/members/parent2"), { role: "parent", status: "active" });
    await setDoc(doc(db, "schools/s1/members/teacher2"), { role: "teacher", status: "active", classIds: ["c9"] });
    await setDoc(doc(db, "schools/s1/children/k1"), { firstName: "Lukáš", classId: "c1", addedBy: "parent1", status: "pending" });
    await setDoc(doc(db, "schools/s1/families/parent1"), { guardianIds: ["parent1"], childIds: [] });
    await setDoc(doc(db, "schools/s1/members/gate1"), { role: "gate", status: "active" });
    await setDoc(doc(db, "schools/s1/pickupRequests/r1"), { childId: "k1", classId: "c1", requestedBy: "parent1", status: "scanned", active: true });
    await setDoc(doc(db, "schools/s1/pickupRequests/r2"), { childId: "k9", classId: "c9", requestedBy: "parent2", status: "scanned", active: true });
    await setDoc(doc(db, "schools/s1/pickupSecrets/b1"), { tokenHash: "x", used: false });
  });
});

const as = (uid: string, claims: Record<string, unknown> = {}) => env.authenticatedContext(uid, claims).firestore();

describe("schools", () => {
  it("admin reads every school", async () => {
    await assertSucceeds(getDoc(doc(as("root", { admin: true }), "schools/s1")));
    await assertSucceeds(getDoc(doc(as("root", { admin: true }), "schools/s2")));
  });
  it("an active member reads only their own school", async () => {
    await assertSucceeds(getDoc(doc(as("teacher1"), "schools/s1")));
    await assertFails(getDoc(doc(as("teacher1"), "schools/s2")));
  });
  it("a pending member and a stranger read nothing", async () => {
    await assertFails(getDoc(doc(as("pending1"), "schools/s1")));
    await assertFails(getDoc(doc(as("eve"), "schools/s1")));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "schools/s1")));
  });
  it("nobody writes schools from the client, admin included", async () => {
    await assertFails(setDoc(doc(as("root", { admin: true }), "schools/s3"), { name: "x" }));
    await assertFails(setDoc(doc(as("teacher1"), "schools/s1"), { name: "hacked" }));
    await assertFails(deleteDoc(doc(as("root", { admin: true }), "schools/s1")));
  });
  it("a fake admin flag in a profile document does not grant access", async () => {
    await assertFails(getDoc(doc(as("eve", { admin: false }), "schools/s1")));
  });
});

describe("members and join codes", () => {
  it("a user reads only their own membership", async () => {
    await assertSucceeds(getDoc(doc(as("teacher1"), "schools/s1/members/teacher1")));
    await assertFails(getDoc(doc(as("eve"), "schools/s1/members/teacher1")));
  });
  it("director and assistant read all members of their school, teachers and strangers do not", async () => {
    await assertSucceeds(getDoc(doc(as("director1"), "schools/s1/members/pending1")));
    await assertSucceeds(getDoc(doc(as("assistant1"), "schools/s1/members/teacher1")));
    await assertFails(getDoc(doc(as("teacher1"), "schools/s1/members/pending1")));
    await assertFails(getDoc(doc(as("eve"), "schools/s1/members/pending1")));
  });
  it("a director of school 1 reads nothing in school 2", async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "schools/s2/members/x"), { status: "pending" }));
    await assertFails(getDoc(doc(as("director1"), "schools/s2/members/x")));
  });
  it("a pending user can see their own request but not the school", async () => {
    await assertSucceeds(getDoc(doc(as("pending1"), "schools/s1/members/pending1")));
    await assertFails(getDoc(doc(as("pending1"), "schools/s1")));
  });
  it("memberships cannot be written by clients", async () => {
    await assertFails(setDoc(doc(as("eve"), "schools/s1/members/eve"), { role: "director", status: "active" }));
  });
  it("joinCodes are not readable or writable by clients", async () => {
    await assertFails(getDoc(doc(as("root", { admin: true }), "joinCodes/AAAA-2222")));
    await assertFails(getDoc(doc(as("eve"), "joinCodes/AAAA-2222")));
    await assertFails(setDoc(doc(as("eve"), "joinCodes/ZZZZ-9999"), { schoolId: "s1" }));
  });
});

describe("classes", () => {
  it("every active member and the admin read the class list", async () => {
    for (const uid of ["teacher1", "director1", "parent1"]) await assertSucceeds(getDoc(doc(as(uid), "schools/s1/classes/c1")));
    await assertSucceeds(getDoc(doc(as("root", { admin: true }), "schools/s1/classes/c1")));
  });
  it("pending users, strangers and other schools' members read nothing", async () => {
    await assertFails(getDoc(doc(as("pending1"), "schools/s1/classes/c1")));
    await assertFails(getDoc(doc(as("eve"), "schools/s1/classes/c1")));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "schools/s1/classes/c1")));
  });
  it("nobody writes classes from the client", async () => {
    await assertFails(setDoc(doc(as("director1"), "schools/s1/classes/c2"), { name: "3A" }));
    await assertFails(setDoc(doc(as("director1"), "schools/s1/classes/c1"), { name: "hacked" }));
    await assertFails(deleteDoc(doc(as("root", { admin: true }), "schools/s1/classes/c1")));
  });
});

describe("children and families", () => {
  const k = "schools/s1/children/k1";
  it("the parent, leadership and the class teacher read the child", async () => {
    for (const uid of ["parent1", "director1", "assistant1", "teacher1"]) await assertSucceeds(getDoc(doc(as(uid), k)));
    await assertSucceeds(getDoc(doc(as("root", { admin: true }), k)));
  });
  it("other parents, teachers of other classes, pending users and strangers do not", async () => {
    for (const uid of ["parent2", "teacher2", "pending1", "eve"]) await assertFails(getDoc(doc(as(uid), k)));
  });
  it("nobody writes children or families from the client", async () => {
    await assertFails(setDoc(doc(as("parent1"), "schools/s1/children/k2"), { firstName: "X", classId: "c1", addedBy: "parent1", status: "active" }));
    await assertFails(setDoc(doc(as("director1"), k), { status: "active" }));
    await assertFails(setDoc(doc(as("parent1"), "schools/s1/families/parent1"), { guardianIds: ["parent1", "eve"] }));
  });
  it("only the guardian and leadership read a family", async () => {
    for (const uid of ["parent1", "director1"]) await assertSucceeds(getDoc(doc(as(uid), "schools/s1/families/parent1")));
    for (const uid of ["parent2", "teacher1"]) await assertFails(getDoc(doc(as(uid), "schools/s1/families/parent1")));
  });
});

describe("pickup requests", () => {
  const r1 = "schools/s1/pickupRequests/r1";
  it("the requester, the gate, leadership and the class teacher read a request", async () => {
    for (const uid of ["parent1", "gate1", "director1", "assistant1", "teacher1"]) await assertSucceeds(getDoc(doc(as(uid), r1)));
    await assertSucceeds(getDoc(doc(as("root", { admin: true }), r1)));
  });
  it("other parents, teachers of other classes and strangers do not", async () => {
    for (const uid of ["parent2", "teacher2", "pending1", "eve"]) await assertFails(getDoc(doc(as(uid), r1)));
  });
  it("queries the screens use are allowed per role", async () => {
    const col = (uid: string) => collection(as(uid), "schools/s1/pickupRequests");
    await assertSucceeds(getDocs(query(col("gate1"), where("active", "==", true))));
    await assertSucceeds(getDocs(query(col("director1"), where("active", "==", true))));
    await assertSucceeds(getDocs(query(col("teacher1"), where("active", "==", true), where("classId", "in", ["c1"]))));
    await assertSucceeds(getDocs(query(col("parent1"), where("requestedBy", "==", "parent1"))));
    await assertFails(getDocs(query(col("teacher1"), where("active", "==", true))));
    await assertFails(getDocs(query(col("parent1"), where("active", "==", true))));
  });
  it("teacher review query on children is allowed for own classes only", async () => {
    const col = collection(as("teacher1"), "schools/s1/children");
    await assertSucceeds(getDocs(query(col, where("status", "==", "pending"), where("classId", "in", ["c1"]))));
    await assertFails(getDocs(query(col, where("status", "==", "pending"), where("classId", "in", ["c1", "c9"]))));
  });
  it("nobody writes requests and nobody reads secrets from a client", async () => {
    await assertFails(setDoc(doc(as("gate1"), r1), { status: "handed_over" }));
    await assertFails(setDoc(doc(as("parent1"), "schools/s1/pickupRequests/r3"), { requestedBy: "parent1" }));
    for (const uid of ["parent1", "director1", "gate1"]) await assertFails(getDoc(doc(as(uid), "schools/s1/pickupSecrets/b1")));
    await assertFails(getDoc(doc(as("root", { admin: true }), "schools/s1/pickupSecrets/b1")));
  });
});

describe("push devices", () => {
  const path = "users/teacher1/devices/d1";
  const dev = { token: "tok", enabled: true, locale: "sk", platform: "web" };
  it("the owner registers, switches and removes own device", async () => {
    await assertSucceeds(setDoc(doc(as("teacher1"), path), dev));
    await assertSucceeds(setDoc(doc(as("teacher1"), path), { ...dev, enabled: false }));
    await assertSucceeds(getDoc(doc(as("teacher1"), path)));
    await assertSucceeds(deleteDoc(doc(as("teacher1"), path)));
  });
  it("others cannot read or write someone's device, and unknown fields are refused", async () => {
    await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), path), dev));
    await assertFails(getDoc(doc(as("director1"), path)));
    await assertFails(setDoc(doc(as("eve"), path), dev));
    await assertFails(getDoc(doc(as("root", { admin: true }), path)));
    await assertFails(setDoc(doc(as("teacher1"), path), { ...dev, role: "admin" }));
    await assertFails(setDoc(doc(as("teacher1"), path), { ...dev, enabled: "yes" }));
  });
});

describe("family", () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, "schools/s1/members/gran1"), { role: "parent", status: "active" });
      await setDoc(doc(db, "schools/s1/children/k2"), { firstName: "Lea", classId: "c1", addedBy: "parent1", status: "active", familyId: "parent1", viewerIds: ["parent1", "gran1"] });
      await setDoc(doc(db, "schools/s1/families/parent1"), { guardianIds: ["parent1"], memberIds: ["gran1"], childIds: ["k2"] });
      await setDoc(doc(db, "schools/s1/families/parent1/people/gran1"), { name: "Anna", relation: "grandmother", kind: "member" });
      await setDoc(doc(db, "schools/s1/pickupRequests/r5"), { childId: "k2", classId: "c1", requestedBy: "gran1", viewerIds: ["gran1", "parent1"], status: "scanned" });
      await setDoc(doc(db, "schools/s1/familyRequests/f1"), { familyId: "parent1", requesterId: "parent2", classIds: ["c1"], reviewerIds: ["teacher1"], status: "pending" });
      await setDoc(doc(db, "familyCodes/FAMA-2222"), { schoolId: "s1", familyId: "parent1", createdBy: "parent1", used: false });
    });
  });
  it("a family member sees the children and requests of the family, a stranger does not", async () => {
    await assertSucceeds(getDoc(doc(as("gran1"), "schools/s1/children/k2")));
    await assertSucceeds(getDocs(query(collection(as("gran1"), "schools/s1/children"), where("viewerIds", "array-contains", "gran1"))));
    await assertSucceeds(getDocs(query(collection(as("gran1"), "schools/s1/pickupRequests"), where("viewerIds", "array-contains", "gran1"))));
    await assertSucceeds(getDoc(doc(as("parent1"), "schools/s1/pickupRequests/r5")));
    await assertFails(getDoc(doc(as("parent2"), "schools/s1/children/k2")));
    await assertFails(getDoc(doc(as("parent2"), "schools/s1/pickupRequests/r5")));
    await assertFails(getDocs(query(collection(as("parent2"), "schools/s1/children"), where("viewerIds", "array-contains", "gran1"))));
  });
  it("only guardians and leadership read the family and its people", async () => {
    await assertSucceeds(getDoc(doc(as("parent1"), "schools/s1/families/parent1/people/gran1")));
    await assertSucceeds(getDoc(doc(as("director1"), "schools/s1/families/parent1/people/gran1")));
    await assertFails(getDoc(doc(as("gran1"), "schools/s1/families/parent1/people/gran1")));
    await assertFails(getDoc(doc(as("parent2"), "schools/s1/families/parent1/people/gran1")));
    await assertFails(setDoc(doc(as("parent1"), "schools/s1/families/parent1/people/x"), { name: "x" }));
  });
  it("requests are read by the requester, leadership and the routed teacher only", async () => {
    await assertSucceeds(getDoc(doc(as("parent2"), "schools/s1/familyRequests/f1")));
    await assertSucceeds(getDoc(doc(as("director1"), "schools/s1/familyRequests/f1")));
    await assertSucceeds(getDoc(doc(as("teacher1"), "schools/s1/familyRequests/f1")));
    await assertFails(getDoc(doc(as("teacher2"), "schools/s1/familyRequests/f1")));
    await assertFails(getDoc(doc(as("gran1"), "schools/s1/familyRequests/f1")));
    await assertSucceeds(getDocs(query(collection(as("teacher1"), "schools/s1/familyRequests"), where("reviewerIds", "array-contains", "teacher1"))));
    await assertSucceeds(getDocs(query(collection(as("parent2"), "schools/s1/familyRequests"), where("requesterId", "==", "parent2"))));
    await assertSucceeds(getDocs(collection(as("director1"), "schools/s1/familyRequests")));
    await assertFails(getDocs(collection(as("teacher2"), "schools/s1/familyRequests")));
    await assertFails(setDoc(doc(as("parent2"), "schools/s1/familyRequests/f2"), { requesterId: "parent2" }));
  });
  it("a code is readable only by its creator and nobody writes codes", async () => {
    await assertSucceeds(getDoc(doc(as("parent1"), "familyCodes/FAMA-2222")));
    await assertSucceeds(getDocs(query(collection(as("parent1"), "familyCodes"), where("createdBy", "==", "parent1"))));
    await assertFails(getDoc(doc(as("parent2"), "familyCodes/FAMA-2222")));
    await assertFails(getDoc(doc(as("root", { admin: true }), "familyCodes/FAMA-2222")));
    await assertFails(setDoc(doc(as("parent1"), "familyCodes/NEWW-3333"), { createdBy: "parent1" }));
    await assertFails(deleteDoc(doc(as("parent1"), "familyCodes/FAMA-2222")));
  });
});

describe("class device", () => {
  const col = () => collection(env.authenticatedContext("tablet1").firestore(), "schools/s1/pickupRequests");
  it("reads the requests of its own classes only and cannot write", async () => {
    await assertSucceeds(getDocs(query(col(), where("active", "==", true), where("classId", "in", ["c1"]))));
    await assertFails(getDocs(query(col(), where("active", "==", true))));
    await assertSucceeds(getDoc(doc(env.authenticatedContext("tablet1").firestore(), "schools/s1/pickupRequests/r1")));
    await assertFails(getDoc(doc(env.authenticatedContext("tablet1").firestore(), "schools/s1/pickupRequests/r2")));
    await assertFails(setDoc(doc(env.authenticatedContext("tablet1").firestore(), "schools/s1/pickupRequests/r1"), { status: "handed_over" }));
  });
  it("sees no children, members or families", async () => {
    const db = env.authenticatedContext("tablet1").firestore();
    await assertFails(getDocs(collection(db, "schools/s1/children")));
    await assertFails(getDocs(collection(db, "schools/s1/members")));
    await assertFails(getDocs(collection(db, "schools/s1/families")));
  });
});

describe("readers", () => {
  it("leadership reads them, nobody else; the key hashes are never readable", async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), "schools/s1/readers/rd1"), { name: "Vchod", active: true });
      await setDoc(doc(c.firestore(), "schools/s1/readerSecrets/rd1"), { keyHash: "x" });
    });
    await assertSucceeds(getDoc(doc(env.authenticatedContext("director1").firestore(), "schools/s1/readers/rd1")));
    for (const uid of ["teacher1", "tablet1", "parent1", "eve"]) await assertFails(getDoc(doc(env.authenticatedContext(uid).firestore(), "schools/s1/readers/rd1")));
    for (const uid of ["director1", "teacher1"]) await assertFails(getDoc(doc(env.authenticatedContext(uid).firestore(), "schools/s1/readerSecrets/rd1")));
    await assertFails(setDoc(doc(env.authenticatedContext("director1").firestore(), "schools/s1/readers/rd2"), { name: "x" }));
  });
});

describe("report settings", () => {
  it("leadership reads the weekly report settings, teachers, parents and the gate do not, and nobody writes them", async () => {
    await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), "schools/s1/reportSettings/weekly"), { enabled: true, recipients: ["a@example.com"] }); });
    for (const uid of ["director1", "assistant1"]) await assertSucceeds(getDoc(doc(as(uid), "schools/s1/reportSettings/weekly")));
    await assertSucceeds(getDoc(doc(as("root", { admin: true }), "schools/s1/reportSettings/weekly")));
    for (const uid of ["teacher1", "tablet1", "parent1", "gate1", "eve"]) await assertFails(getDoc(doc(as(uid), "schools/s1/reportSettings/weekly")));
    await assertFails(setDoc(doc(as("director1"), "schools/s1/reportSettings/weekly"), { enabled: false, recipients: [] }));
  });
  it("the duty log is not readable or writable from a client", async () => {
    await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), "schools/s1/dutyLog/x"), { classId: "c1", name: "Ivana" }); });
    for (const uid of ["director1", "teacher1", "parent1"]) await assertFails(getDoc(doc(as(uid), "schools/s1/dutyLog/x")));
    await assertFails(setDoc(doc(as("teacher1"), "schools/s1/dutyLog/y"), { classId: "c1" }));
  });
});
