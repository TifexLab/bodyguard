"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { createUserWithEmailAndPassword, updateProfile } from "firebase/auth";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db } from "@/firebase/client";
import { sendVerification } from "@/firebase/authMail";
import { authErrorKey } from "@/components/authErrors";
import { Link, useRouter } from "@/i18n/navigation";

export default function RegisterPage() {
  const t = useTranslations("Auth");
  const tl = useTranslations("Legal");
  const locale = useLocale();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const firstName = String(f.get("firstName")).trim();
    const lastName = String(f.get("lastName")).trim();
    const email = String(f.get("email")).trim();
    const password = String(f.get("password"));
    if (!f.get("consent")) return setError("consentRequired");
    setBusy(true);
    setError(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: `${firstName} ${lastName}` });
      await setDoc(doc(db, "users", cred.user.uid), {
        firstName,
        lastName,
        email,
        locale,
        createdAt: serverTimestamp(),
      });
      await cred.user.getIdToken(true);
      await sendVerification(cred.user, locale).catch(() => undefined);
      router.replace("/verify");
    } catch (err) {
      setError(authErrorKey(err));
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <h1>{t("registerTitle")}</h1>
      <form className="card" onSubmit={onSubmit}>
        <label>{t("firstName")}<input name="firstName" autoComplete="given-name" required /></label>
        <label>{t("lastName")}<input name="lastName" autoComplete="family-name" required /></label>
        <label>{t("email")}<input name="email" type="email" autoComplete="email" required /></label>
        <label>{t("password")}<input name="password" type="password" autoComplete="new-password" minLength={8} required /></label>
        <label className="check"><input name="consent" type="checkbox" /><span>{tl.rich("consent", { priv: (c) => <Link href="/privacy" target="_blank">{c}</Link>, terms: (c) => <Link href="/terms" target="_blank">{c}</Link> })}</span></label>
        {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
        <button className="btn" aria-busy={busy} disabled={busy}>{t("register")}</button>
      </form>
      <p className="muted">{t("haveAccount")} <Link href="/login">{t("login")}</Link></p>
    </main>
  );
}
