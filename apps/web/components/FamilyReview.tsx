"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/firebase/client";
import { reviewFamilyRequest } from "@/firebase/api";

type Req = { id: string; requesterId: string; requesterName: string; relation: string; kind: string; childNames: string[]; classNames: string[] };

/** Family requests waiting for approval: leadership sees all, a teacher the ones for their classes. */
export function FamilyReview({ schoolId, uid, leadership }: { schoolId: string; uid: string; leadership: boolean }) {
  const t = useTranslations("Family");
  const tr = useTranslations("Relations");
  const [reqs, setReqs] = useState<Req[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const col = collection(db, "schools", schoolId, "familyRequests");
    const q = leadership ? col : query(col, where("reviewerIds", "array-contains", uid));
    return onSnapshot(q, (s) => setReqs(s.docs.filter((d) => d.get("status") === "pending").map((d) => ({
      id: d.id, requesterId: String(d.get("requesterId")), requesterName: String(d.get("requesterName") ?? ""), relation: String(d.get("relation") ?? ""), kind: String(d.get("kind")),
      childNames: (d.get("childNames") as string[]) ?? [], classNames: (d.get("classNames") as string[]) ?? [],
    }))), () => setReqs([]));
  }, [schoolId, uid, leadership]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try { await fn(); } catch { setError("generic"); }
  }
  if (reqs === null) return null;
  return (
    <section style={{ display: "grid", gap: 12 }}>
      <h2>{t("reviewTitle")} ({reqs.length})</h2>
      {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
      {reqs.length === 0 && <p className="muted">{t("reviewEmpty")}</p>}
      <div className="list">
        {reqs.map((r) => (
          <details className="acc" key={r.id}>
            <summary>
              <span><strong>{r.requesterName}</strong> <span className="muted">· {tr(r.relation)}</span></span>
              <span className="arrow">›</span>
            </summary>
            <div className="acc-body">
              <span className="muted">{r.kind === "guardian" ? t("asGuardian") : t("asMember")}</span>
              <span>{t("forChildren", { names: r.childNames.join(", "), classes: r.classNames.join(", ") })}</span>
              {r.requesterId === uid ? <span className="muted">{t("ownRequest")}</span> : (
                <div className="actions">
                  <button className="btn" onClick={() => run(() => reviewFamilyRequest({ schoolId, requestId: r.id, decision: "approve" }))}>{t("approve")}</button>
                  <button className="btn ghost" onClick={() => run(() => reviewFamilyRequest({ schoolId, requestId: r.id, decision: "reject" }))}>{t("reject")}</button>
                </div>
              )}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
