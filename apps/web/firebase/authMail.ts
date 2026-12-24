import { sendEmailVerification, sendPasswordResetEmail, type User } from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { auth, functions } from "./client";

/** Codes that mean "do not try the fallback": the server answered on purpose. */
const FINAL = new Set(["functions/resource-exhausted", "functions/invalid-argument", "functions/unauthenticated"]);

/**
 * Sends the verification e-mail through KidGate's own mail (Resend). When that is unavailable
 * (for example the key is not configured yet) Firebase's built-in e-mail is used instead.
 */
export async function sendVerification(user: User, lang: string) {
  try {
    await httpsCallable(functions, "sendVerificationEmail")({ lang });
  } catch (e: any) {
    if (FINAL.has(e?.code)) throw e;
    auth.languageCode = lang;
    await sendEmailVerification(user);
  }
}

export async function sendReset(email: string, lang: string) {
  try {
    await httpsCallable(functions, "sendPasswordReset")({ email, lang });
  } catch (e: any) {
    if (FINAL.has(e?.code)) throw e;
    auth.languageCode = lang;
    await sendPasswordResetEmail(auth, email);
  }
}
