"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { collection, onSnapshot, orderBy, query } from "firebase/firestore";
import { db } from "@/firebase/client";
import { createSchool, regenerateJoinCode } from "@/firebase/api";
import { useIsAdmin } from "@/components/useIsAdmin";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";

type School = { id: string; name: string; joinCode: string };

export default function AdminSchoolsPage() {
  const t = useTranslations("AdminSchools");
  const { admin, ready } = useIsAdmin();
  const [schools, setSchools] = useState<School[]>([]);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!admin) return;
    const q = query(collection(db, "schools"), orderBy("createdAt", "desc"));
    return onSnapshot(q, (s) => setSchools(s.docs.map((d) => ({ id: d.id, name: d.get("name"), joinCode: d.get("joinCode") }))));
  }, [admin]);

  async function onCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    setMsg(null);
    try {
      const r = await createSchool({ name: String(f.get("name")), directorEmail: String(f.get("directorEmail")) });
      setMsg({ kind: "ok", text: t(r.directorAttached ? "createdAttached" : "createdInvited", { code: r.joinCode }) });
      form.reset();
    } catch {
      setMsg({ kind: "err", text: t("failed") });
    }
    setBusy(false);
  }

  async function onRegenerate(id: string) {
    setMsg(null);
    try {
      await regenerateJoinCode(id);
    } catch {
      setMsg({ kind: "err", text: t("failed") });
    }
  }

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
    } catch {
      setCopied(null);
    }
  }

  if (!ready) return null;
  if (!admin) {
    return (
      <main className="auth">
        <h1>{t("title")}</h1>
        <p className="muted">{t("noAccess")}</p>
        <Link href="/">{t("back")}</Link>
      </main>
    );
  }

  return (
    <main className="wide narrow">
      <BackLink href="/" />
      <h1>{t("title")}</h1>
      <form className="card" onSubmit={onCreate}>
        <h2>{t("create")}</h2>
        <label>{t("name")}<input name="name" minLength={2} maxLength={120} required /></label>
        <label>{t("directorEmail")}<input name="directorEmail" type="email" required /></label>
        {msg && <p role={msg.kind === "err" ? "alert" : "status"} className={msg.kind === "err" ? "err" : "ok"}>{msg.text}</p>}
        <button className="btn" aria-busy={busy} disabled={busy}>{t("createButton")}</button>
      </form>
      <h2>{t("list")}</h2>
      {schools.length === 0 && <p className="muted">{t("empty")}</p>}
      <div className="list">
        {schools.map((s) => (
          <div className="card" key={s.id}>
            <strong>{s.name}</strong>
            <div className="code" aria-label={t("joinCode")}>{s.joinCode}</div>
            <div className="actions">
              <button className="btn ghost" onClick={() => copy(s.joinCode)}>{copied === s.joinCode ? t("copied") : t("copy")}</button>
              <button className="btn ghost" onClick={() => onRegenerate(s.id)}>{t("regenerate")}</button>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
