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
