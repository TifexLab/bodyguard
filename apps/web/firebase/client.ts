import { getApp, getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions } from "firebase/functions";

const useEmulators = process.env.NEXT_PUBLIC_USE_EMULATORS === "true";

// Public web config comes from NEXT_PUBLIC_* env vars (never committed; see .env.example).
const app = getApps().length
  ? getApp()
  : initializeApp({
      // Placeholder keeps builds/prerender working without env; real Auth calls fail until the key is configured.
      apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? (useEmulators ? "demo-key" : "missing-config"),
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "bodyguard-5a327",
      appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
      messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID, // needed for push notifications
    });

export { app };
export const auth = getAuth(app);
export const db = getFirestore(app);
export const functions = getFunctions(app, "europe-west1");

const g = globalThis as { __bgEmulators?: boolean };
if (useEmulators && typeof window !== "undefined" && !g.__bgEmulators) {
  g.__bgEmulators = true;
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  connectFunctionsEmulator(functions, "127.0.0.1", 5001);
}
