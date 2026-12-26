import { initializeApp } from "firebase-admin/app";
import { setGlobalOptions } from "firebase-functions/v2";
import { onCall } from "firebase-functions/v2/https";

initializeApp();
// EU region, same as Firestore (eur3) - SPEC §16.
// maxInstances caps the cost of a flood of requests (the Blaze plan has no hard spending limit).
setGlobalOptions({ region: "europe-west1", maxInstances: 20 });

export const ping = onCall(() => ({ ok: true, time: new Date().toISOString() }));
export { createSchool, regenerateJoinCode, claimInvites } from "./schools";
export { requestJoin, reviewMember, changeMemberRole } from "./members";
export { createClass, renameClass, assignTeacher } from "./classes";
export { addChild, reviewChild, deleteChild } from "./children";
export { setPresence } from "./presence";
export { createPickup, cancelPickup, scanPickup, markSentToLocker, returnToClass, returnToGate, confirmHandover, confirmReceived } from "./pickup";
export { createFamilyCode, revokeFamilyCode, claimFamilyCode, reviewFamilyRequest, removeFamilyMember } from "./family";
export { removeMember, deleteAccount } from "./account";
export { createClassDevice, setClassDeviceClasses, resetClassDevicePassword } from "./devices";
export { createReader, rotateReaderKey, deleteReader, scanPickupToken } from "./readers";
export { announcePickup, arrivePickup, updatePickupSettings } from "./pickup";
export { assignChip, removeChip } from "./chips";
export { sendVerificationEmail, sendPasswordReset } from "./mail";
export { getPickupReport, recordDuty, saveReportSettings, sendReportNow, weeklyReports } from "./reports";
