"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { EmailAuthProvider, reauthenticateWithCredential, signOut, type User } from "firebase/auth";
import { auth } from "@/firebase/client";
import { deleteAccount } from "@/firebase/api";
import { useRouter } from "@/i18n/navigation";
import { HoldButton } from "@/components/HoldButton";

/** Permanently delete the own account and all data (re-enter password, tick the confirmation). */
export function DeleteAccount({ user }: { user: User }) {
  const t = useTranslations("DeleteAccount");
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setMsg(null);
    if (!f.get("sure")) return setMsg("confirm");
    setBusy(true);
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email ?? "", String(f.get("password"))));
      await user.getIdToken(true); // fresh auth_time, the server requires a recent sign-in
      await deleteAccount();
      await signOut(auth).catch(() => undefined);
      router.replace("/");
      return;
    } catch (err) {
      const c = (err as { code?: string }).code ?? "";
      setMsg(c === "auth/invalid-credential" || c === "auth/wrong-password" ? "wrong" : c === "auth/too-many-requests" ? "tooMany" : c === "functions/failed-precondition" ? "admin" : c === "auth/network-request-failed" ? "network" : "generic");
    }
    setBusy(false);
  }

  return (
    <details className="join danger-zone">
      <summary>{t("title")}</summary>
      <form onSubmit={onSubmit} style={{ display: "grid", gap: 12 }}>
        <p className="muted">{t("warning")}</p>
        <label>{t("password")}<input name="password" type="password" autoComplete="current-password" required /></label>
        <label className="check"><input name="sure" type="checkbox" /> {t("sure")}</label>
        {msg && <p role="alert" className="err">{t(`errors.${msg}`)}</p>}
        <HoldButton submit busy={busy}>{t("delete")}</HoldButton>
      </form>
    </details>
  );
}
