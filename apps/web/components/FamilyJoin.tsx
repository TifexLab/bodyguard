"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/firebase/client";
import { claimFamilyCode } from "@/firebase/api";

type Req = { id: string; childNames: string[]; status: string; kind: string };

/** Enter a family code from a guardian: creates a request that a teacher approves. Shows the user's requests. */
export function FamilyJoin({ schoolId, uid }: { schoolId: string; uid: string }) {
  const t = useTranslations("Family");
  const [reqs, setReqs] = useState<Req[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => onSnapshot(query(collection(db, "schools", schoolId, "familyRequests"), where("requesterId", "==", uid)),
    (s) => setReqs(s.docs.map((d) => ({ id: d.id, childNames: (d.get("childNames") as string[]) ?? [], status: String(d.get("status")), kind: String(d.get("kind")) }))), () => setReqs([])), [schoolId, uid]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const code = String(new FormData(form).get("code"));
    setBusy(true);
    setError(null);
    setSent(false);
    try {
      await claimFamilyCode({ code });
      form.reset();
      setSent(true);
    } catch (err) {
      const c = (err as { code?: string }).code ?? "";
      setError(c === "functions/not-found" ? "notFound" : c === "functions/resource-exhausted" ? "tooMany" : c === "functions/failed-precondition" ? "profile" : c === "functions/already-exists" ? "exists" : c === "functions/invalid-argument" ? "own" : "generic");
    }
    setBusy(false);
  }

  return (
    <details className="join" open={reqs.some((r) => r.status === "pending")}>
      <summary>{t("haveCode")}</summary>
      <form onSubmit={onSubmit} style={{ display: "grid", gap: 12 }}>
        <p className="muted">{t("claimHint")}</p>
        <label>{t("codeLabel")}<input name="code" autoComplete="off" autoCapitalize="characters" placeholder="XXXX-XXXX" required /></label>
        {error && <p role="alert" className="err">{t(`claimErrors.${error}`)}</p>}
        {sent && <p role="status" className="ok">{t("claimSent")}</p>}
        <button className="btn" aria-busy={busy} disabled={busy}>{t("claim")}</button>
      </form>
      {reqs.map((r) => (
        <div className="row" key={r.id} style={{ marginTop: 8 }}>
          <span><strong>{r.childNames.join(", ")}</strong><br /><span className="muted">{r.kind === "guardian" ? t("guardian") : t("member")}</span></span>
          <span className={r.status === "approved" ? "ok" : "muted"}>{t(`reqStatus.${r.status}`)}</span>
        </div>
      ))}
    </details>
  );
}
