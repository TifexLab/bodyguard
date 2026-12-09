import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from "firebase/firestore";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "bodyguard-rules-test",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const profile = { firstName: "Jana", lastName: "Testová", email: "jana@example.com", locale: "sk", createdAt: new Date() };
const asJana = () => env.authenticatedContext("jana", { email: "jana@example.com" }).firestore();

describe("users/{uid}", () => {
  it("lets a user create their own profile", async () => {
    await assertSucceeds(setDoc(doc(asJana(), "users/jana"), profile));
  });
  it("rejects creating a profile for someone else", async () => {
    await assertFails(setDoc(doc(asJana(), "users/other"), profile));
  });
  it("rejects extra fields such as a role", async () => {
    await assertFails(setDoc(doc(asJana(), "users/jana"), { ...profile, role: "admin" }));
  });
  it("rejects an e-mail that differs from the account e-mail", async () => {
    await assertFails(setDoc(doc(asJana(), "users/jana"), { ...profile, email: "evil@example.com" }));
  });
  it("rejects anonymous access", async () => {
    await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), "users/jana"), profile));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "users/jana")));
  });
  it("lets the owner read, but not other users", async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "users/jana"), profile));
    await assertSucceeds(getDoc(doc(asJana(), "users/jana")));
    await assertFails(getDoc(doc(env.authenticatedContext("eve", { email: "eve@example.com" }).firestore(), "users/jana")));
  });
  it("lets the owner edit allowed fields only", async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "users/jana"), profile));
    await assertSucceeds(updateDoc(doc(asJana(), "users/jana"), { phone: "+421900000000" }));
    await assertSucceeds(updateDoc(doc(asJana(), "users/jana"), { relation: "mother" }));
    await assertFails(updateDoc(doc(asJana(), "users/jana"), { relation: "emperor" }));
    await assertFails(updateDoc(doc(asJana(), "users/jana"), { email: "x@example.com" }));
    await assertFails(updateDoc(doc(asJana(), "users/jana"), { role: "admin" }));
  });
  it("forbids deleting a profile from the client", async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "users/jana"), profile));
    await assertFails(deleteDoc(doc(asJana(), "users/jana")));
  });
});

describe("everything else", () => {
  it("is denied by default", async () => {
    await assertFails(setDoc(doc(asJana(), "schools/s1"), { name: "x" }));
    await assertFails(getDoc(doc(asJana(), "schools/s1")));
  });
});
