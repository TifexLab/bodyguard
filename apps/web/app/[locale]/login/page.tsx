"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { signInWithEmailAndPassword } from "firebase/auth";
import { sendReset } from "@/firebase/authMail";
import { auth } from "@/firebase/client";
import { authErrorKey } from "@/components/authErrors";
import { Link, useRouter } from "@/i18n/navigation";

export default function LoginPage() {
  const t = useTranslations("Auth");
  const locale = useLocale();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const cred = await signInWithEmailAndPassword(auth, String(f.get("email")).trim(), String(f.get("password")));
      router.replace(cred.user.emailVerified ? "/" : "/verify");
    } catch (err) {
      setError(authErrorKey(err));
      setBusy(false);
    }
  }

  async function onReset(form: HTMLFormElement | null) {
    const email = String(new FormData(form ?? undefined).get("email") ?? "").trim();
    if (!email) return setError("invalidEmail");
    setError(null);
    try {
      await sendReset(email, locale);
      setInfo("resetSent");
    } catch (err) {
      setError(authErrorKey(err));
    }
  }

  return (
    <main className="auth">
      <h1>{t("loginTitle")}</h1>
      <form className="card" onSubmit={onSubmit}>
        <label>{t("email")}<input name="email" type="email" autoComplete="email" required /></label>
        <label>{t("password")}<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
        {info && <p role="status" className="ok">{t(info)}</p>}
        <button className="btn" aria-busy={busy} disabled={busy}>{t("login")}</button>
        <button type="button" className="btn ghost" onClick={(e) => onReset(e.currentTarget.form)}>{t("forgot")}</button>
      </form>
      <p className="muted">{t("noAccount")} <Link href="/register">{t("register")}</Link></p>
    </main>
  );
}
