"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { collection, onSnapshot, query, where, type Timestamp } from "firebase/firestore";
import { db } from "@/firebase/client";
import { confirmHandover, scanPickup } from "@/firebase/api";
import { useMember } from "@/components/useMember";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";
import { DutyBar } from "@/components/DutyBar";
import { useAlertSound } from "@/components/useAlertSound";

type Req = { id: string; childName: string; className: string; relation: string; requesterName: string; status: string; scannedMs: number };
const ALLOWED = ["gate", "director", "deputy", "assistant"];

/** Gate view: every active request with its state; the gatekeeper confirms the hand-over. Also takes a scanner's input. */
export default function GatePage() {
  const t = useTranslations("Gate");
  const tr = useTranslations("Relations");
  const locale = useLocale();
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user, me, denied } = useMember(schoolId);
  const [reqs, setReqs] = useState<Req[] | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const allowed = me !== null && (me.admin || ALLOWED.includes(me.role));
  useEffect(() => {
    if (!user || !allowed) return;
    return onSnapshot(query(collection(db, "schools", schoolId, "pickupRequests"), where("active", "==", true)), (s) =>
      setReqs(s.docs.map((d) => ({
        id: d.id, childName: d.get("childName"), className: d.get("className"), relation: d.get("relation"), requesterName: d.get("requesterName") ?? "",
        status: d.get("status"), scannedMs: (d.get("scannedAt") as Timestamp | null)?.toMillis() ?? Date.now(),
      })).sort((a, b) => a.scannedMs - b.scannedMs)), () => setReqs([]));
  }, [user, allowed, schoolId]);

  async function onScan(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = input.current?.value.trim() ?? "";
    if (input.current) input.current.value = "";
    if (!code) return;
    try {
      const r = await scanPickup({ code });
      setNotice({ kind: "ok", text: t("scanned", { names: r.children.join(", "), classes: r.classes.join(", ") }) });
    } catch (err) {
      const c = (err as { code?: string }).code;
      setNotice({ kind: "err", text: t(c === "functions/deadline-exceeded" ? "scanExpired" : c === "functions/failed-precondition" ? "scanUsed" : "scanUnknown") });
    }
    input.current?.focus();
  }

  // Sound for children that are already in the locker room and wait for the hand-over at the gate.
  const sound = useAlertSound((reqs ?? []).filter((r) => r.status === "sent_to_locker").map((r) => r.id));

  if (denied || (me && !allowed)) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!me || !reqs) return null;
  const time = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

  return (
    <main className="wide">
      <BackLink href={`/school/${schoolId}`} />
      <h1>{t("title")} <span className="muted">({reqs.length})</span></h1>
      <DutyBar sound={sound} />
      <form className="card" onSubmit={onScan}>
        <label>{t("scanLabel")}<input ref={input} name="code" autoComplete="off" placeholder={t("scanPlaceholder")} /></label>
        {notice && <p role={notice.kind === "err" ? "alert" : "status"} className={notice.kind === "err" ? "err" : "ok"}>{notice.text}</p>}
      </form>
      {reqs.length === 0 && <p className="muted">{t("empty")}</p>}
      <div className="list">
        {reqs.map((r) => (
          <div className="card" key={r.id} style={r.status === "sent_to_locker" ? { borderColor: "var(--accent)" } : undefined}>
            <div className="actions" style={{ justifyContent: "space-between" }}>
              <strong style={{ fontSize: 20 }}>{r.childName}</strong>
              <span className="chip">{r.className}</span>
            </div>
            <span className="muted">{t("pickedBy", { who: tr(r.relation), name: r.requesterName })} · {time(r.scannedMs)}</span>
            <span className={r.status === "sent_to_locker" ? "ok" : "muted"}>{t(`st.${r.status}`)}</span>
            <button className="btn" onClick={() => confirmHandover({ schoolId, requestId: r.id }).catch(() => setNotice({ kind: "err", text: t("error") }))}>{t("handover")}</button>
          </div>
        ))}
      </div>
    </main>
  );
}
