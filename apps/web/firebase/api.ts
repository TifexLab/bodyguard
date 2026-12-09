import { httpsCallable } from "firebase/functions";
import { functions } from "./client";

export const createSchool = (data: { name: string; directorEmail: string }) =>
  httpsCallable<typeof data, { schoolId: string; joinCode: string; directorAttached: boolean }>(functions, "createSchool")(data).then((r) => r.data);

export const regenerateJoinCode = (schoolId: string) =>
  httpsCallable<{ schoolId: string }, { joinCode: string }>(functions, "regenerateJoinCode")({ schoolId }).then((r) => r.data);

export const claimInvites = () =>
  httpsCallable<undefined, { claimed: number }>(functions, "claimInvites")().then((r) => r.data);
