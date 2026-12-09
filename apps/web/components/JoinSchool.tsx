"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { requestJoin } from "@/firebase/api";

const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL;

/** Shown to a user who is not in any school yet: enter the code the school gave you. */
export function JoinSchool({ onJoined }: { onJoined: () => void }) {
  const t = useTranslations("Join");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code"));
    setBusy(true);
    setError(null);
    try {
      await requestJoin(code);
      onJoined();
    } catch (err) {
      const c = (err as { code?: string }).code;
      setError(c === "functions/not-found" ? "notFound" : c === "functions/resource-exhausted" ? "tooMany" : c === "functions/permission-denied" ? "blocked" : "generic");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} style={{ display: "grid", gap: 12 }}>
      <h2>{t("title")}</h2>
      <p className="muted">{t("hint")}</p>
      <label>{t("code")}<input name="code" autoComplete="off" autoCapitalize="characters" placeholder="XXXX-XXXX" required /></label>
      {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
      <button className="btn" disabled={busy}>{t("send")}</button>
      <p className="muted">{t("contact")}{SUPPORT_EMAIL && <small style={{ display: "block", opacity: 0.7 }}>{t("contactBackup")} <span style={{ userSelect: "all" }}>{SUPPORT_EMAIL}</span></small>}</p>
    </form>
  );
}
