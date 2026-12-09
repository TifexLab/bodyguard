import { httpsCallable } from "firebase/functions";
import { functions } from "./client";

export const createSchool = (data: { name: string; directorEmail: string }) =>
  httpsCallable<typeof data, { schoolId: string; joinCode: string; directorAttached: boolean }>(functions, "createSchool")(data).then((r) => r.data);

export const regenerateJoinCode = (schoolId: string) =>
  httpsCallable<{ schoolId: string }, { joinCode: string }>(functions, "regenerateJoinCode")({ schoolId }).then((r) => r.data);

export const claimInvites = () =>
  httpsCallable<undefined, { claimed: number }>(functions, "claimInvites")().then((r) => r.data);

export const requestJoin = (code: string) =>
  httpsCallable<{ code: string }, { schoolId: string; schoolName: string; status: string }>(functions, "requestJoin")({ code }).then((r) => r.data);

export const reviewMember = (data: { schoolId: string; uid: string; decision: "approve" | "reject"; role?: string }) =>
  httpsCallable<typeof data, { status: string }>(functions, "reviewMember")(data).then((r) => r.data);

export const createClass = (data: { schoolId: string; name: string }) =>
  httpsCallable<typeof data, { classId: string }>(functions, "createClass")(data).then((r) => r.data);

export const renameClass = (data: { schoolId: string; classId: string; name: string }) =>
  httpsCallable<typeof data, { name: string }>(functions, "renameClass")(data).then((r) => r.data);

export const assignTeacher = (data: { schoolId: string; classId: string; uid: string; assigned: boolean }) =>
  httpsCallable<typeof data, { ok: true }>(functions, "assignTeacher")(data).then((r) => r.data);

export const addChild = (data: { schoolId: string; firstName: string; lastName: string; classId: string }) =>
  httpsCallable<typeof data, { childId: string }>(functions, "addChild")(data).then((r) => r.data);

export const reviewChild = (data: { schoolId: string; childId: string; decision: "approve" | "reject" }) =>
  httpsCallable<typeof data, { status: string }>(functions, "reviewChild")(data).then((r) => r.data);

export const changeMemberRole = (data: { schoolId: string; uid: string; role: string }) =>
  httpsCallable<typeof data, { role: string }>(functions, "changeMemberRole")(data).then((r) => r.data);
