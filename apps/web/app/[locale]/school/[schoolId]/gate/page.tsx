"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Timestamp, collection, doc, getDoc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/firebase/client";
import { confirmHandover, returnToGate, scanPickup } from "@/firebase/api";
import { useMember } from "@/components/useMember";
import { Link } from "@/i18n/navigation";
import { useSwipeBack } from "@/components/useSwipeBack";
import dynamic from "next/dynamic";
import { Skeleton } from "@/components/Skeleton";

// The camera scanner (with its QR decoder) is downloaded only when the camera is opened.
const QrCameraScanner = dynamic(() => import("@/components/QrCameraScanner").then((m) => m.QrCameraScanner), { ssr: false });

type Req = { id: string; childName: string; className: string; relation: string; requesterName: string; status: string; scannedMs: number; advance: boolean; arrived: boolean; advExpMs: number; handedMs: number; arriving: boolean; arrivingMs: number; received: boolean };
type Tone = "green" | "orange" | "red" | "grey";
const RANK: Record<Tone, number> = { green: 0, orange: 1, red: 2, grey: 3 };
const ARRIVING_MS = 4 * 60_000; // the parent's QR is valid for a few minutes; after that "showing the QR" no longer counts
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
  const [camera, setCamera] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(i); }, []);

  const allowed = me !== null && (me.admin || ALLOWED.includes(me.role));
  useEffect(() => {
    if (!user || !allowed) return;
    getDoc(doc(db, "schools", schoolId)).then((sn) => setMode(String(sn.get("settings.advancePickup") ?? "off")), () => undefined);
    const col = collection(db, "schools", schoolId, "pickupRequests");
    const toReqs = (s: { docs: { id: string; get: (f: string) => unknown }[] }): Req[] => s.docs.map((d) => ({
      id: d.id, childName: String(d.get("childName")), className: String(d.get("className")), relation: String(d.get("relation")), requesterName: String(d.get("requesterName") ?? ""),
      status: String(d.get("status")), scannedMs: (d.get("scannedAt") as Timestamp | null)?.toMillis() ?? Date.now(),
      advance: d.get("advance") === true, arrived: d.get("arrived") === true, advExpMs: (d.get("advanceExpiresAt") as Timestamp | null)?.toMillis() ?? 0, handedMs: (d.get("handedOverAt") as Timestamp | null)?.toMillis() ?? 0,
      arriving: d.get("arriving") === true, arrivingMs: (d.get("arrivingAt") as Timestamp | null)?.toMillis() ?? 0, received: !!d.get("receivedConfirmedAt"),
    }));
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const u1 = onSnapshot(query(col, where("active", "==", true)), (s) => setReqs(toReqs(s).sort((a, b) => a.scannedMs - b.scannedMs)), () => setReqs([]));
    // Everything handed over today stays listed as the day's record.
    const u2 = onSnapshot(query(col, where("scannedAt", ">=", Timestamp.fromDate(midnight))), (s) => setToday(toReqs(s)), () => setToday([]));
    return () => { u1(); u2(); };
  }, [user, allowed, schoolId]);

  async function submit(code: string) {
    try {
      const r = await scanPickup({ code });
      setNotice({ kind: "ok", text: t("scanned", { names: r.children.join(", "), classes: r.classes.join(", ") }) });
    } catch (err) {
      const c = (err as { code?: string }).code;
      setNotice({ kind: "err", text: t(c === "functions/deadline-exceeded" ? "scanExpired" : c === "functions/failed-precondition" ? "scanUsed" : "scanUnknown") });
    }
  }

  // Keyboard-wedge scanners type the code into the field and press Enter.
  async function onScan(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = input.current?.value.trim() ?? "";
    if (input.current) input.current.value = "";
    if (!code) return;
    await submit(code);
    input.current?.focus();
  }

  useSwipeBack(`/school/${schoolId}`, allowed); // swipe right = back
  if (denied || (me && !allowed)) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!me || !reqs) return <Skeleton />;
  const stale = (r: Req) => r.advance && !r.arrived && r.advExpMs > 0 && r.advExpMs < now; // the parent did not arrive in time
  const live = reqs.filter((r) => !stale(r));
  const colors = mode !== "off"; // colour coding only where the school allows advance pickup
  // Colour = what the gatekeeper may do. Grey: still in the class. Green: the parent is verified by QR. Orange: the parent is at the gate
  // (or showing the QR) and must still be verified. Red: requested in advance, the parent has not arrived.
  const tone = (r: Req): Tone => r.status !== "sent_to_locker" ? "grey"
    : !r.advance ? "green"
    : r.arrived ? (mode === "qr" ? "green" : "orange")
    : r.arriving && now - r.arrivingMs < ARRIVING_MS ? "orange" : "red";
  const detail = (r: Req): string | null => !r.advance ? null
    : r.arrived ? (mode === "qr" ? "advAtGate" : "advVerify")
    : r.arriving && now - r.arrivingMs < ARRIVING_MS ? "advWaitQr" : "advComing";
  const inLocker = live.filter((r) => r.status === "sent_to_locker").sort((a, b) => RANK[tone(a)] - RANK[tone(b)] || a.scannedMs - b.scannedMs);
  const requested = live.filter((r) => r.status !== "sent_to_locker");
  const needsQr = (r: Req) => mode === "qr" && r.advance && !r.arrived; // two steps: wait for the parent's QR
  const passed = today.filter((r) => r.status === "handed_over").sort((a, b) => (b.handedMs || b.scannedMs) - (a.handedMs || a.scannedMs));
  const hand = (id: string) => confirmHandover({ schoolId, requestId: id }).catch(() => setNotice({ kind: "err", text: t("error") }));
  const takeBack = (r: Req) => { if (window.confirm(t("confirmReturnGate", { name: r.childName }))) returnToGate({ schoolId, requestId: r.id }).catch(() => setNotice({ kind: "err", text: t("error") })); };
  const time = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const Row = ({ r }: { r: Req }) => {
    const tn = tone(r);
    const d = colors ? detail(r) : null;
    return (
      <div className={colors ? `row tone-${tn}` : r.status === "sent_to_locker" ? "row" : "row dim"}>
        <span className="name">{r.childName}</span>
        <span className="cls">{r.className}</span>
        <button className={tn === "green" ? "btn" : "btn ghost"} disabled={needsQr(r)} onClick={() => hand(r.id)}>{t("handover")}</button>
        <span className="meta">{colors && <><strong className={`tag tag-${tn}`}>{t(`tone.${tn}`)}</strong> · </>}{d ? <>{t(d)} · </> : null}{t("pickedBy", { who: tr(r.relation), name: r.requesterName })} · {time(r.scannedMs)}</span>
      </div>
    );
  };

  return (
    <main className="wide">
      <div className="hdr">
        <h1>{t("title")} <span className="muted">({reqs.length})</span></h1>
        <form onSubmit={onScan} className="scan">
          <input ref={input} name="code" autoComplete="off" aria-label={t("scanLabel")} placeholder={t("scanPlaceholder")} />
        </form>
        <button className="btn icon" aria-label={t("scanCamera")} title={t("scanCamera")} onClick={() => { setNotice(null); setCamera(true); }}>📷</button>
      </div>
      {camera && <QrCameraScanner onCode={(code) => { setCamera(false); void submit(code); }} onClose={() => setCamera(false)} />}
      {notice && <p role={notice.kind === "err" ? "alert" : "status"} className={notice.kind === "err" ? "err" : "ok"}>{notice.text}</p>}
      {colors && <div className="legend" aria-label={t("legend")}>
        {(["green", "orange", "red", "grey"] as Tone[]).map((k) => <span key={k}><i className={`dot dot-${k}`} aria-hidden="true" />{t(`tone.${k}`)}</span>)}
      </div>}
      <div className="actions">
        <button className={tab === "active" ? "btn" : "btn ghost"} onClick={() => setTab("active")}>{t("tabActive")} ({reqs.length})</button>
        <button className={tab === "passed" ? "btn" : "btn ghost"} onClick={() => setTab("passed")}>{t("tabPassed")} ({passed.length})</button>
      </div>
      {tab === "passed" ? (
        <>
          {passed.length === 0 && <p className="muted">{t("emptyPassed")}</p>}
          <div className="rows">
            {passed.map((r) => (
              <div className={colors ? "row tone-green" : "row"} key={r.id}>
                <span className="name">{r.childName}</span>
                <span className="cls">{r.className}</span>
                {r.received ? <span className="ok">{t("received")}</span> : <button className="btn ghost" onClick={() => takeBack(r)}>{t("returnToGate")}</button>}
                <span className="meta"><span className="ok">{t("passedAt", { time: time(r.handedMs || r.scannedMs) })}</span> · {t("pickedBy", { who: tr(r.relation), name: r.requesterName })}</span>
              </div>
            ))}
          </div>
        </>
      ) : (
      <>
      {reqs.length === 0 && <p className="muted">{t("empty")}</p>}
      {inLocker.length > 0 && <h2 className="rows-head">{t("inLockerTitle")} ({inLocker.length})</h2>}
      <div className="rows">{inLocker.map((r) => <Row key={r.id} r={r} />)}</div>
      {requested.length > 0 && <h2 className="rows-head dim">{t("requestedTitle")} ({requested.length})</h2>}
      <div className="rows">{requested.map((r) => <Row key={r.id} r={r} />)}</div>
      </>
      )}
    </main>
  );
}
