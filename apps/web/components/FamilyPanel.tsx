"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { collection, doc, onSnapshot, query, where, type Timestamp } from "firebase/firestore";
import { db } from "@/firebase/client";
import { createFamilyCode, removeFamilyMember, revokeFamilyCode } from "@/firebase/api";

type Person = { uid: string; name: string; relation: string; kind: string };
type Code = { code: string; kind: string; expiresMs: number };

/**
 * Family of one or more approved children, for its guardians: add a second guardian or other members
 * (grandparents, aunts, ...) with a one-time code, and remove members. Renders nothing for non-guardians.
 */
export function FamilyPanel({ schoolId, familyId, uid }: { schoolId: string; familyId: string; uid: string }) {
  const t = useTranslations("Family");
  const tr = useTranslations("Relations");
  const [guardians, setGuardians] = useState<string[] | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [codes, setCodes] = useState<Code[]>([]);
  const [kind, setKind] = useState<"guardian" | "member">("member");
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const un1 = onSnapshot(doc(db, "schools", schoolId, "families", familyId), (s) => setGuardians(((s.get("guardianIds") as string[]) ?? [])), () => setGuardians(null));
    const un2 = onSnapshot(collection(db, "schools", schoolId, "families", familyId, "people"), (s) =>
      setPeople(s.docs.map((d) => ({ uid: d.id, name: String(d.get("name") ?? ""), relation: String(d.get("relation") ?? ""), kind: String(d.get("kind") ?? "") }))), () => setPeople([]));
    const un3 = onSnapshot(query(collection(db, "familyCodes"), where("createdBy", "==", uid)), (s) =>
      setCodes(s.docs.filter((d) => d.get("schoolId") === schoolId && d.get("familyId") === familyId && !d.get("used")).map((d) => ({ code: d.id, kind: String(d.get("kind")), expiresMs: (d.get("expiresAt") as Timestamp).toMillis() }))), () => setCodes([]));
    return () => { un1(); un2(); un3(); };
  }, [schoolId, familyId, uid]);

  if (guardians === null || !guardians.includes(uid)) return null;
  const twoGuardians = guardians.length >= 2;
  const effectiveKind = twoGuardians ? "member" : kind;
  const now = Date.now();
  const live = codes.filter((c) => c.expiresMs > now);
  const fmt = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "numeric" });

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (err) {
      const c = (err as { code?: string }).code;
      setError(c === "functions/resource-exhausted" ? "limit" : c === "functions/permission-denied" ? "denied" : "generic");
    }
    setBusy(false);
  }

  return (
    <section className="card">
      <h2>{t("title")}</h2>
      <p className="muted">{t("hint")}</p>
      <div className="list">
        <div className="row"><span><strong>{t("you")}</strong><br /><span className="muted">{t("guardian")}</span></span></div>
        {people.map((p) => (
          <div className="row" key={p.uid}>
            <span><strong>{p.name}</strong><br /><span className="muted">{tr(p.relation)} · {p.kind === "guardian" ? t("guardian") : t("member")}</span></span>
            {p.kind === "member" && <button className="btn ghost" aria-busy={busy} disabled={busy} onClick={() => run(() => removeFamilyMember({ schoolId, familyId, uid: p.uid }))}>{t("remove")}</button>}
          </div>
        ))}
      </div>
      {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
      <details className="join">
        <summary>{t("addPerson")}</summary>
        <div style={{ display: "grid", gap: 12 }}>
          <label>{t("kindLabel")}
            <select value={effectiveKind} onChange={(e) => setKind(e.target.value as "guardian" | "member")}>
              <option value="member">{t("kindMember")}</option>
              {!twoGuardians && <option value="guardian">{t("kindGuardian")}</option>}
            </select>
          </label>
          <button className="btn" aria-busy={busy} disabled={busy} onClick={() => run(async () => { const r = await createFamilyCode({ schoolId, familyId, kind: effectiveKind }); setFresh(r.code); })}>{t("createCode")}</button>
          {fresh && (
            <div className="card" style={{ justifyItems: "center", textAlign: "center" }}>
              <span className="code">{fresh}</span>
              <span className="muted">{t("codeHint")}</span>
            </div>
          )}
          {live.length > 0 && <h2>{t("openCodes")}</h2>}
          {live.map((c) => (
            <div className="row" key={c.code}>
              <span><span className="code" style={{ fontSize: "1.1rem" }}>{c.code}</span><br /><span className="muted">{c.kind === "guardian" ? t("guardian") : t("member")} · {t("validUntil", { date: fmt(c.expiresMs) })}</span></span>
              <button className="btn ghost" aria-busy={busy} disabled={busy} onClick={() => run(() => revokeFamilyCode({ code: c.code }))}>{t("revoke")}</button>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
