"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/firebase/client";
import { deleteChild } from "@/firebase/api";
import type { MyChild } from "./useMyChildren";
import { HoldButton } from "@/components/HoldButton";

const norm = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Permanent deletion of one child with the typed name as confirmation. Only a guardian (or the person who added a
 * child that is still waiting for approval) gets the option; the server checks it again.
 */
export function DeleteChild({ schoolId, uid, child }: { schoolId: string; uid: string; child: MyChild }) {
  const t = useTranslations("Children.delete");
  const [allowed, setAllowed] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fullName = `${child.firstName} ${child.lastName}`.trim();

  useEffect(() => {
    let live = true;
    if (!child.familyId) { setAllowed(child.addedBy === uid); return; }
    // the family document is readable by its guardians only
    getDoc(doc(db, "schools", schoolId, "families", child.familyId))
      .then((s) => { if (live) setAllowed(s.exists() && ((s.get("guardianIds") as string[]) ?? []).includes(uid)); })
      .catch(() => { if (live) setAllowed(false); });
    return () => { live = false; };
  }, [schoolId, uid, child.familyId, child.addedBy]);

  if (!allowed) return null;

  async function onDelete(e: FormEvent) {
    e.preventDefault();
    if (busy || norm(typed) !== norm(fullName)) return;
    setBusy(true);
    setError(null);
    try {
      await deleteChild({ schoolId, childId: child.id, confirmName: typed });
    } catch (err) {
      const c = (err as { code?: string }).code;
      setError(c === "functions/permission-denied" ? "denied" : c === "functions/invalid-argument" ? "mismatch" : "generic");
      setBusy(false);
    }
  }

  return (
    <details className="join">
      <summary className="danger-link">{t("open")}</summary>
      <form className="confirm" onSubmit={onDelete} style={{ marginTop: 10, display: "grid", gap: 10 }}>
        <p><strong>{t("warning", { name: fullName })}</strong></p>
        <p className="muted">{t("what")}</p>
        <label>{t("typeName", { name: fullName })}
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
        </label>
        {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
        <HoldButton submit busy={busy} disabled={norm(typed) !== norm(fullName)}>{t("confirm")}</HoldButton>
      </form>
    </details>
  );
}
