// Usage: node scripts/set-admin.js <email> [--revoke]
// Sets/removes the custom claim `admin` on an existing account. Uses the Auth emulator when
// FIREBASE_AUTH_EMULATOR_HOST is set, otherwise real credentials (GOOGLE_APPLICATION_CREDENTIALS).
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");

const [email, flag] = process.argv.slice(2);
if (!email) { console.error("Usage: node scripts/set-admin.js <email> [--revoke]"); process.exit(1); }

initializeApp({ projectId: process.env.GCLOUD_PROJECT || "bodyguard-5a327" });
(async () => {
  const auth = getAuth();
  const user = await auth.getUserByEmail(email);
  await auth.setCustomUserClaims(user.uid, { ...(user.customClaims || {}), admin: flag !== "--revoke" });
  console.log(`${email}: admin=${flag !== "--revoke"} (sign out and in again to refresh the token)`);
})().catch((e) => { console.error(e.message); process.exit(1); });
