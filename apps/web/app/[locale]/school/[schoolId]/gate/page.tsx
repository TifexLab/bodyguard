"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Timestamp, collection, doc, getDoc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/firebase/client";
import { confirmHandover, scanPickup } from "@/firebase/api";
import { useMember } from "@/components/useMember";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";

type Req = { id: string; childName: string; className: string; relation: string; requesterName: string; status: string; scannedMs: number; advance: boolean; arrived: boolean; advExpMs: number; handedMs: number };
const ALLOWED = ["gate", "director", "deputy", "assistant"];

/** Gate view: every active request with its state; the gatekeeper confirms the hand-over. Also takes a scanner's input. */
export default function GatePage() {
  const t = useTranslations("Gate");
  const tr = useTranslations("Relations");
  const locale = useLocale();
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user, me, denied } = useMember(schoolId);
  const [reqs, setReqs] = useState<Req[] | null>(null);
  const [mode, setMode] = useState<string>("off");
  const [today, setToday] = useState<Req[]>([]);
  const [tab, setTab] = useState<"active" | "passed">("active");
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const allowed = me !== null && (me.admin || ALLOWED.includes(me.role));
  useEffect(() => {
    if (!user || !allowed) return;
    getDoc(doc(db, "schools", schoolId)).then((sn) => setMode(String(sn.get("settings.advancePickup") ?? "off")), () => undefined);
    const col = collection(db, "schools", schoolId, "pickupRequests");
    const toReqs = (s: { docs: { id: string; get: (f: string) => unknown }[] }): Req[] => s.docs.map((d) => ({
      id: d.id, childName: String(d.get("childName")), className: String(d.get("className")), relation: String(d.get("relation")), requesterName: String(d.get("requesterName") ?? ""),
      status: String(d.get("status")), scannedMs: (d.get("scannedAt") as Timestamp | null)?.toMillis() ?? Date.now(),
      advance: d.get("advance") === true, arrived: d.get("arrived") === true, advExpMs: (d.get("advanceExpiresAt") as Timestamp | null)?.toMillis() ?? 0, handedMs: (d.get("handedOverAt") as Timestamp | null)?.toMillis() ?? 0,
    }));
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const u1 = onSnapshot(query(col, where("active", "==", true)), (s) => setReqs(toReqs(s).sort((a, b) => a.scannedMs - b.scannedMs)), () => setReqs([]));
    // Everything handed over today stays listed as the day's record.
    const u2 = onSnapshot(query(col, where("scannedAt", ">=", Timestamp.fromDate(midnight))), (s) => setToday(toReqs(s)), () => setToday([]));
    return () => { u1(); u2(); };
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

  if (denied || (me && !allowed)) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!me || !reqs) return null;
  const stale = (r: Req) => r.advance && !r.arrived && r.advExpMs > 0 && r.advExpMs < Date.now(); // the parent did not arrive in time
  const live = reqs.filter((r) => !stale(r));
  // Children at the gate whose parent has arrived come first.
  const inLocker = live.filter((r) => r.status === "sent_to_locker").sort((a, b) => Number(b.arrived) - Number(a.arrived) || a.scannedMs - b.scannedMs);
  const requested = live.filter((r) => r.status !== "sent_to_locker");
  const needsQr = (r: Req) => mode === "qr" && r.advance && !r.arrived; // two steps: wait for the parent's QR
  const passed = today.filter((r) => r.status === "handed_over").sort((a, b) => (b.handedMs || b.scannedMs) - (a.handedMs || a.scannedMs));
  const hand = (id: string) => confirmHandover({ schoolId, requestId: id }).catch(() => setNotice({ kind: "err", text: t("error") }));
  const time = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

  return (
    <main className="wide">
      <BackLink href={`/school/${schoolId}`} />
      <h1>{t("title")} <span className="muted">({reqs.length})</span></h1>
      <form className="card" onSubmit={onScan}>
        <label>{t("scanLabel")}<input ref={input} name="code" autoComplete="off" placeholder={t("scanPlaceholder")} /></label>
        {notice && <p role={notice.kind === "err" ? "alert" : "status"} className={notice.kind === "err" ? "err" : "ok"}>{notice.text}</p>}
      </form>
      <div className="actions">
        <button className={tab === "active" ? "btn" : "btn ghost"} onClick={() => setTab("active")}>{t("tabActive")} ({reqs.length})</button>
        <button className={tab === "passed" ? "btn" : "btn ghost"} onClick={() => setTab("passed")}>{t("tabPassed")} ({passed.length})</button>
      </div>
      {tab === "passed" ? (
        <>
          {passed.length === 0 && <p className="muted">{t("emptyPassed")}</p>}
          <div className="rows">
            {passed.map((r) => (
              <div className="row" key={r.id}>
                <span className="name">{r.childName}</span>
                <span className="cls">{r.className}</span>
                <span className="ok">{t("passedAt", { time: time(r.handedMs || r.scannedMs) })}</span>
                <span className="meta">{t("pickedBy", { who: tr(r.relation), name: r.requesterName })}</span>
              </div>
            ))}
          </div>
        </>
      ) : (
      <>
      {reqs.length === 0 && <p className="muted">{t("empty")}</p>}
      {inLocker.length > 0 && <h2 className="rows-head">{t("inLockerTitle")} ({inLocker.length})</h2>}
      <div className="rows">
        {inLocker.map((r) => (
          <div className="row" key={r.id}>
            <span className="name">{r.childName}</span>
            <span className="cls">{r.className}</span>
            <button className="btn" disabled={needsQr(r)} onClick={() => hand(r.id)}>{t("handover")}</button>
            <span className="meta">{r.advance ? (r.arrived ? <strong className="ok">{t("advAtGate")} · </strong> : <strong className="adv">{t(needsQr(r) ? "advWaitQr" : "advComing")} · </strong>) : null}{t("pickedBy", { who: tr(r.relation), name: r.requesterName })} · {time(r.scannedMs)}</span>
          </div>
        ))}
      </div>
      {requested.length > 0 && <h2 className="rows-head dim">{t("requestedTitle")} ({requested.length})</h2>}
      <div className="rows">
        {requested.map((r) => (
          <div className="row dim" key={r.id}>
            <span className="name">{r.childName}</span>
            <span className="cls">{r.className}</span>
            <button className="btn ghost" disabled={needsQr(r)} onClick={() => hand(r.id)}>{t("handover")}</button>
            <span className="meta">{r.advance ? <strong className="adv">{r.arrived ? t("advAtGate") : t("advComing")} · </strong> : null}{t("pickedBy", { who: tr(r.relation), name: r.requesterName })} · {time(r.scannedMs)} · {t("st.scanned")}</span>
          </div>
        ))}
      </div>
      </>
      )}
    </main>
  );
}
