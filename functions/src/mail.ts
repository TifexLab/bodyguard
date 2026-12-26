import { createHash } from "node:crypto";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { defineSecret } from "firebase-functions/params";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { EMAIL_RE } from "./common";
import { callerIp, limit } from "./limits";

/** Resend API key. Set it with `firebase functions:secrets:set RESEND_API_KEY`; never commit it. */
export const RESEND_API_KEY = defineSecret("RESEND_API_KEY");

const FROM = "KidGate <noreply@kidgate.org>";
const APP_URL = "https://www.kidgate.org";
const THROTTLE_MS = 60_000;

type Lang = "sk" | "en" | "uk";
const lang = (v: unknown): Lang => (v === "en" || v === "uk" ? v : "sk");

const COPY: Record<"verify" | "reset", Record<Lang, { subject: string; title: string; body: string; button: string; ignore: string }>> = {
  verify: {
    sk: { subject: "Potvrďte e-mail v KidGate", title: "Potvrďte svoj e-mail", body: "Ďakujeme za registráciu v aplikácii KidGate. Kliknutím na tlačidlo potvrdíte svoju e-mailovú adresu.", button: "Potvrdiť e-mail", ignore: "Ak ste sa neregistrovali, tento e-mail ignorujte." },
    en: { subject: "Confirm your email in KidGate", title: "Confirm your email", body: "Thank you for signing up for KidGate. Click the button to confirm your email address.", button: "Confirm email", ignore: "If you did not sign up, you can ignore this email." },
    uk: { subject: "Підтвердьте e-mail у KidGate", title: "Підтвердьте свій e-mail", body: "Дякуємо за реєстрацію в KidGate. Натисніть кнопку, щоб підтвердити свою адресу електронної пошти.", button: "Підтвердити e-mail", ignore: "Якщо ви не реєструвалися, проігноруйте цей лист." },
  },
  reset: {
    sk: { subject: "Obnovenie hesla v KidGate", title: "Obnovenie hesla", body: "Dostali sme žiadosť o obnovenie hesla k Vášmu účtu v KidGate. Kliknutím na tlačidlo nastavíte nové heslo.", button: "Nastaviť nové heslo", ignore: "Ak ste o obnovenie nežiadali, tento e-mail ignorujte, heslo ostane nezmenené." },
    en: { subject: "Reset your KidGate password", title: "Reset your password", body: "We received a request to reset the password of your KidGate account. Click the button to set a new password.", button: "Set a new password", ignore: "If you did not request this, ignore this email; your password stays unchanged." },
    uk: { subject: "Відновлення пароля в KidGate", title: "Відновлення пароля", body: "Ми отримали запит на відновлення пароля вашого облікового запису KidGate. Натисніть кнопку, щоб встановити новий пароль.", button: "Встановити новий пароль", ignore: "Якщо ви не робили цей запит, проігноруйте лист; пароль залишиться без змін." },
  },
};

function render(kind: "verify" | "reset", l: Lang, link: string) {
  const c = COPY[kind][l];
  const html = `<!doctype html><html lang="${l}"><body style="margin:0;background:#0b0f0d;font-family:Arial,Helvetica,sans-serif;color:#e8efe9">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:480px;background:#141a17;border-radius:14px;padding:28px">
<tr><td style="font-size:20px;font-weight:700;color:#3ddc84;padding-bottom:12px">KidGate</td></tr>
<tr><td style="font-size:18px;font-weight:700;padding-bottom:10px">${c.title}</td></tr>
<tr><td style="font-size:15px;line-height:1.5;padding-bottom:22px">${c.body}</td></tr>
<tr><td style="padding-bottom:22px"><a href="${link}" style="background:#3ddc84;color:#06140c;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px;display:inline-block">${c.button}</a></td></tr>
<tr><td style="font-size:12px;line-height:1.5;color:#9aa8a0">${c.ignore}</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${c.title}\n\n${c.body}\n\n${link}\n\n${c.ignore}\n`;
  return { subject: c.subject, html, text };
}

/** Sends one e-mail through Resend. Throws failed-precondition when the key is not configured (the web app then falls back to Firebase's own mail). */
export async function sendMail(to: string, mail: { subject: string; html: string; text: string; attachments?: { filename: string; content: string }[] }) {
  const key = RESEND_API_KEY.value();
  if (!key) throw new HttpsError("failed-precondition", "E-mail sending is not configured.");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], subject: mail.subject, html: mail.html, text: mail.text, ...(mail.attachments ? { attachments: mail.attachments } : {}) }),
  });
  if (!res.ok) {
    console.error("Resend rejected the message", res.status);
    throw new HttpsError("internal", "E-mail could not be sent.");
  }
}

/** True when the same kind of mail to the same address was already sent in the last minute; records this attempt otherwise. */
async function throttled(kind: string, email: string): Promise<boolean> {
  const ref = getFirestore().doc(`mailThrottle/${createHash("sha256").update(`${kind}:${email}`).digest("hex")}`);
  return getFirestore().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const last = s.data()?.at as Timestamp | undefined;
    if (last && Date.now() - last.toMillis() < THROTTLE_MS) return true;
    tx.set(ref, { at: Timestamp.now() });
    return false;
  });
}

const actionSettings = (l: Lang) => ({ url: `${APP_URL}/${l}/login` });

export const sendVerificationEmail = onCall({ secrets: [RESEND_API_KEY] }, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const email = req.auth.token.email;
  if (!email) throw new HttpsError("failed-precondition", "The account has no e-mail address.");
  if (req.auth.token.email_verified === true) return { sent: false, alreadyVerified: true };
  const l = lang(req.data?.lang);
  if (await throttled("verify", email.toLowerCase())) throw new HttpsError("resource-exhausted", "Please wait a minute before requesting another e-mail.");
  const link = await getAuth().generateEmailVerificationLink(email, actionSettings(l));
  await sendMail(email, render("verify", l, link));
  return { sent: true };
});

/** Always answers the same way, so it cannot be used to find out which addresses have an account. */
export const sendPasswordReset = onCall({ secrets: [RESEND_API_KEY] }, async (req) => {
  const email = typeof req.data?.email === "string" ? req.data.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email) || email.length > 200) throw new HttpsError("invalid-argument", "Enter a valid e-mail address.");
  const l = lang(req.data?.lang);
  // Per caller address, so the form cannot be used to mail many different addresses.
  await limit(getFirestore(), "resetIp", callerIp(req), 10, 60 * 60_000);
  let link: string;
  try {
    link = await getAuth().generatePasswordResetLink(email, actionSettings(l));
  } catch (e: any) {
    // An unknown address and any other failure to prepare the link get the same neutral answer, so the form never reveals which
    // addresses have an account. Only the error code is logged (not the address) to keep real problems visible.
    if (e?.code !== "auth/user-not-found" && e?.code !== "auth/email-not-found") console.error("Password reset link failed", e?.code ?? "unknown");
    return { ok: true };
  }
  if (await throttled("reset", email)) return { ok: true };
  await sendMail(email, render("reset", l, link));
  return { ok: true };
});
