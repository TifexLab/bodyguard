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

export const deleteChild = (data: { schoolId: string; childId: string; confirmName: string }) =>
  httpsCallable<typeof data, { deleted: boolean; familyDeleted: boolean }>(functions, "deleteChild")(data).then((r) => r.data);
export const addChild = (data: { schoolId: string; firstName: string; lastName: string; classId: string }) =>
  httpsCallable<typeof data, { childId: string }>(functions, "addChild")(data).then((r) => r.data);

export const reviewChild = (data: { schoolId: string; childId: string; decision: "approve" | "reject" }) =>
  httpsCallable<typeof data, { status: string }>(functions, "reviewChild")(data).then((r) => r.data);

export const changeMemberRole = (data: { schoolId: string; uid: string; role: string }) =>
  httpsCallable<typeof data, { role: string }>(functions, "changeMemberRole")(data).then((r) => r.data);

export const createPickup = (data: { schoolId: string; childIds: string[] }) =>
  httpsCallable<typeof data, { batchId: string; code: string; expiresAtMs: number }>(functions, "createPickup")(data).then((r) => r.data);

export const announcePickup = (data: { schoolId: string; childIds: string[] }) =>
  httpsCallable<typeof data, { batchId: string; mode: string; expiresAtMs: number }>(functions, "announcePickup")(data).then((r) => r.data);
export const arrivePickup = (data: { schoolId: string; batchId: string }) =>
  httpsCallable<typeof data, { mode: "gate" | "qr"; batchId?: string; code?: string; expiresAtMs?: number }>(functions, "arrivePickup")(data).then((r) => r.data);
export const updatePickupSettings = (data: { schoolId: string; advancePickup: "off" | "gate" | "qr"; advanceMinutes: number; presenceTracking?: boolean; pickupFromEnabled?: boolean; pickupFromTime?: string }) =>
  httpsCallable<typeof data, { advancePickup: string; advanceMinutes: number }>(functions, "updatePickupSettings")(data).then((r) => r.data);
export const setPresence = (data: { schoolId: string; childId: string; present: boolean }) =>
  httpsCallable<typeof data, { present: boolean }>(functions, "setPresence")(data).then((r) => r.data);
export const cancelPickup = (data: { schoolId: string; batchId: string }) =>
  httpsCallable<typeof data, { cancelled: number }>(functions, "cancelPickup")(data).then((r) => r.data);

export const scanPickup = (data: { code: string }) =>
  httpsCallable<typeof data, { children: string[]; classes: string[] }>(functions, "scanPickup")(data).then((r) => r.data);

export const markSentToLocker = (data: { schoolId: string; requestId: string }) =>
  httpsCallable<typeof data, { status: string }>(functions, "markSentToLocker")(data).then((r) => r.data);

export const returnToClass = (data: { schoolId: string; requestId: string }) =>
  httpsCallable<typeof data, { status: string }>(functions, "returnToClass")(data).then((r) => r.data);

export const returnToGate = (data: { schoolId: string; requestId: string }) =>
  httpsCallable<typeof data, { status: string }>(functions, "returnToGate")(data).then((r) => r.data);

export const confirmHandover = (data: { schoolId: string; requestId: string }) =>
  httpsCallable<typeof data, { status: string }>(functions, "confirmHandover")(data).then((r) => r.data);

export const confirmReceived = (data: { schoolId: string; requestId: string }) =>
  httpsCallable<typeof data, { status: string }>(functions, "confirmReceived")(data).then((r) => r.data);

export const createFamilyCode = (data: { schoolId: string; familyId: string; kind: "guardian" | "member" }) =>
  httpsCallable<typeof data, { code: string; expiresAtMs: number }>(functions, "createFamilyCode")(data).then((r) => r.data);
export const revokeFamilyCode = (data: { code: string }) =>
  httpsCallable<typeof data, { revoked: boolean }>(functions, "revokeFamilyCode")(data).then((r) => r.data);
export const claimFamilyCode = (data: { code: string }) =>
  httpsCallable<typeof data, { schoolId: string; requestId: string; status: string }>(functions, "claimFamilyCode")(data).then((r) => r.data);
export const reviewFamilyRequest = (data: { schoolId: string; requestId: string; decision: "approve" | "reject" }) =>
  httpsCallable<typeof data, { status: string }>(functions, "reviewFamilyRequest")(data).then((r) => r.data);
export const removeFamilyMember = (data: { schoolId: string; familyId: string; uid: string }) =>
  httpsCallable<typeof data, { removed: boolean }>(functions, "removeFamilyMember")(data).then((r) => r.data);

export const removeMember = (data: { schoolId: string; uid: string }) =>
  httpsCallable<typeof data, { removed: boolean; children: number; families: number }>(functions, "removeMember")(data).then((r) => r.data);
export const deleteAccount = () =>
  httpsCallable<undefined, { deleted: boolean }>(functions, "deleteAccount")().then((r) => r.data);

export const createClassDevice = (data: { schoolId: string; name: string; classIds: string[] }) =>
  httpsCallable<typeof data, { uid: string; email: string; password: string }>(functions, "createClassDevice")(data).then((r) => r.data);
export const setClassDeviceClasses = (data: { schoolId: string; uid: string; classIds: string[] }) =>
  httpsCallable<typeof data, { classIds: string[] }>(functions, "setClassDeviceClasses")(data).then((r) => r.data);
export const resetClassDevicePassword = (data: { schoolId: string; uid: string }) =>
  httpsCallable<typeof data, { email: string; password: string }>(functions, "resetClassDevicePassword")(data).then((r) => r.data);

export const createReader = (data: { schoolId: string; name: string; location?: "auto" | "class" | "gate" }) =>
  httpsCallable<typeof data, { readerId: string; key: string }>(functions, "createReader")(data).then((r) => r.data);
export const rotateReaderKey = (data: { schoolId: string; readerId: string }) =>
  httpsCallable<typeof data, { key: string }>(functions, "rotateReaderKey")(data).then((r) => r.data);
export const deleteReader = (data: { schoolId: string; readerId: string }) =>
  httpsCallable<typeof data, { deleted: boolean }>(functions, "deleteReader")(data).then((r) => r.data);

export const assignChip = (data: { schoolId: string; childId: string; chip: string }) =>
  httpsCallable<typeof data, { chip: string }>(functions, "assignChip")(data).then((r) => r.data);
export const removeChip = (data: { schoolId: string; childId: string }) =>
  httpsCallable<typeof data, { removed: boolean }>(functions, "removeChip")(data).then((r) => r.data);

export type ReportRow = {
  id: string; requestedAtMs: number; childName: string; className: string; relation: string; requesterName: string; advance: boolean; status: string;
  scannedAtMs: number | null; scannedBy: string; dutyNames: string[];
  sentAtMs: number | null; sentBy: string; sentViaChip: boolean;
  handedAtMs: number | null; handedBy: string; handedViaChip: boolean; teacherUnconfirmed: boolean;
  receivedAtMs: number | null;
};
export const getPickupReport = (data: { schoolId: string; from: string; to: string; classId?: string }) =>
  httpsCallable<typeof data, { rows: ReportRow[]; truncated: boolean }>(functions, "getPickupReport")(data).then((r) => r.data);
export const recordDuty = (data: { schoolId: string; classIds: string[] }) =>
  httpsCallable<typeof data, { ok: boolean }>(functions, "recordDuty")(data).then((r) => r.data);
export const saveReportSettings = (data: { schoolId: string; enabled: boolean; recipients: string[]; lang: string }) =>
  httpsCallable<typeof data, { enabled: boolean; recipients: string[] }>(functions, "saveReportSettings")(data).then((r) => r.data);
export const sendReportNow = (data: { schoolId: string }) =>
  httpsCallable<typeof data, { sent: number; rows: number }>(functions, "sendReportNow")(data).then((r) => r.data);
