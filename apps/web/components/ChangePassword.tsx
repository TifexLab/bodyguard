"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword, type User } from "firebase/auth";

/** Change the password: re-enter the current one, then set a new one (min. 8 characters). */
export function ChangePassword({ user }: { user: User }) {
  const t = useTranslations("Password");
  const [msg, setMsg] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const current = String(f.get("current"));
    const next = String(f.get("next"));
    setMsg(null);
    setOk(false);
    if (next.length < 8) return setMsg("weak");
    if (next !== String(f.get("again"))) return setMsg("mismatch");
    if (next === current) return setMsg("same");
    setBusy(true);
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email ?? "", current));
      await updatePassword(user, next);
      form.reset();
      setOk(true);
    } catch (err) {
      const c = (err as { code?: string }).code ?? "";
      setMsg(c === "auth/invalid-credential" || c === "auth/wrong-password" ? "wrong" : c === "auth/weak-password" ? "weak" : c === "auth/too-many-requests" ? "tooMany" : c === "auth/network-request-failed" ? "network" : "generic");
    }
    setBusy(false);
  }

  return (
    <details className="join">
      <summary>{t("title")}</summary>
      <form onSubmit={onSubmit} style={{ display: "grid", gap: 12 }}>
        <label>{t("current")}<input name="current" type="password" autoComplete="current-password" required /></label>
        <label>{t("next")}<input name="next" type="password" autoComplete="new-password" minLength={8} required /></label>
        <label>{t("again")}<input name="again" type="password" autoComplete="new-password" minLength={8} required /></label>
        {msg && <p role="alert" className="err">{t(`errors.${msg}`)}</p>}
        {ok && <p role="status" className="ok">{t("done")}</p>}
        <button className="btn" aria-busy={busy} disabled={busy}>{t("save")}</button>
      </form>
    </details>
  );
}
