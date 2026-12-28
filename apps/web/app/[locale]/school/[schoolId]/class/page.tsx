"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Timestamp, collection, doc, getDoc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/firebase/client";
import { markSentToLocker, recordDuty, returnToClass, setPresence } from "@/firebase/api";
import { useMember } from "@/components/useMember";
import { DutyBar } from "@/components/DutyBar";
import { OVERDUE_MS, useAlertSound } from "@/components/useAlertSound";
import { Link } from "@/i18n/navigation";
import { useSwipeBack } from "@/components/useSwipeBack";
import { Skeleton } from "@/components/Skeleton";

type Req = { id: string; childName: string; className: string; relation: string; requesterName: string; status: string; scannedMs: number; advance: boolean; arrived: boolean; advExpMs: number; sentMs: number; handedMs: number };
type Kid = { id: string; name: string; className: string; presentAtMs: number };
const LEADERSHIP = ["director", "deputy", "assistant"];

/** Class view: pickup requests for the teacher's classes (leadership sees every class). */
export default function ClassPage() {
  const t = useTranslations("Class");
  const tr = useTranslations("Relations");
  const locale = useLocale();
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user, me, denied } = useMember(schoolId);
  const [reqs, setReqs] = useState<Req[] | null>(null);
  const [today, setToday] = useState<Req[]>([]);
  const [tab, setTab] = useState<"scanned" | "sent_to_locker" | "present">("scanned");
  const [presenceOn, setPresenceOn] = useState(false); // school switch "presence tracking by chip"
  const [kids, setKids] = useState<Kid[]>([]);
  const [error, setError] = useState(false);
  const [classNames, setClassNames] = useState<string[]>([]);

  const leadership = me !== null && (me.admin || LEADERSHIP.includes(me.role));
  useEffect(() => {
    if (!user || !me) return;
    const col = collection(db, "schools", schoolId, "pickupRequests");
    const toReqs = (s: { docs: { id: string; get: (f: string) => unknown }[] }): Req[] =>
      s.docs.map((d) => ({
        id: d.id, childName: String(d.get("childName")), className: String(d.get("className")), relation: String(d.get("relation")),
        requesterName: String(d.get("requesterName") ?? ""), status: String(d.get("status")), scannedMs: (d.get("scannedAt") as Timestamp | null)?.toMillis() ?? Date.now(),
        advance: d.get("advance") === true, arrived: d.get("arrived") === true, advExpMs: (d.get("advanceExpiresAt") as Timestamp | null)?.toMillis() ?? 0,
        sentMs: (d.get("sentToLockerAt") as Timestamp | null)?.toMillis() ?? 0, handedMs: (d.get("handedOverAt") as Timestamp | null)?.toMillis() ?? 0,
      })).sort((a, b) => a.scannedMs - b.scannedMs);
    const map = (s: { docs: { id: string; get: (f: string) => unknown }[] }) => setReqs(toReqs(s));
    const mapToday = (s: { docs: { id: string; get: (f: string) => unknown }[] }) => setToday(toReqs(s));
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const since = Timestamp.fromDate(midnight);
    const fail = () => setReqs([]);
    // Waiting requests and children in the locker room (active), plus everything of today for the "left the class" record.
    if (leadership) {
      const u1 = onSnapshot(query(col, where("active", "==", true)), map, fail);
      const u2 = onSnapshot(query(col, where("scannedAt", ">=", since)), mapToday, () => setToday([]));
      return () => { u1(); u2(); };
    }
    if ((me.role === "teacher" || me.role === "classroom") && me.classIds.length > 0) {
      const ids = me.classIds.slice(0, 30);
      const u1 = onSnapshot(query(col, where("active", "==", true), where("classId", "in", ids)), map, fail);
      const u2 = onSnapshot(query(col, where("classId", "in", ids), where("scannedAt", ">=", since)), mapToday, () => setToday([]));
      return () => { u1(); u2(); };
    }
    setReqs([]);
    setToday([]);
  }, [user, me, schoolId, leadership]);

  useEffect(() => {
    if (!user || !me) return;
    getDoc(doc(db, "schools", schoolId)).then((s) => setPresenceOn(s.get("settings.presenceTracking") === true), () => setPresenceOn(false));
  }, [user, me, schoolId]);

  // The children of the classes this user looks after, for the "present" list (only when presence tracking is on).
  useEffect(() => {
    if (!user || !me || !presenceOn) return;
    const col = collection(db, "schools", schoolId, "children");
    const toKids = (s: { docs: { id: string; get: (f: string) => unknown }[] }) => setKids(s.docs.map((d) => ({
      id: d.id, name: `${d.get("firstName") ?? ""} ${d.get("lastName") ?? ""}`.trim(), className: String(d.get("className") ?? ""),
      presentAtMs: (d.get("presentAt") as Timestamp | undefined)?.toMillis() ?? 0,
    })).sort((a, b) => a.name.localeCompare(b.name)));
    if (leadership) return onSnapshot(query(col, where("status", "==", "active")), toKids, () => setKids([]));
    if (me.classIds.length > 0) return onSnapshot(query(col, where("status", "==", "active"), where("classId", "in", me.classIds.slice(0, 30))), toKids, () => setKids([]));
  }, [user, me, schoolId, leadership, presenceOn]);

  // Names of the classes this teacher / tablet is responsible for ("Trieda 1A, 1B").
  useEffect(() => {
    if (!me || leadership || me.classIds.length === 0) return;
    Promise.all(me.classIds.slice(0, 30).map((id) => getDoc(doc(db, "schools", schoolId, "classes", id)).then((d) => String(d.get("name") ?? ""))))
      .then((n) => setClassNames(n.filter(Boolean).sort()), () => undefined);
  }, [me, leadership, schoolId]);

  const stale = (r: Req) => r.advance && !r.arrived && r.advExpMs > 0 && r.advExpMs < Date.now(); // the parent did not arrive in time
  const waitingNow = (reqs ?? []).filter((r) => r.status === "scanned" && !stale(r)).map((r) => ({ id: r.id, since: r.scannedMs }));
  const sound = useAlertSound(waitingNow);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(i); }, []);
  const overdue = (r: Req) => r.status === "scanned" && now - r.scannedMs >= OVERDUE_MS;
  useSwipeBack(`/school/${schoolId}`, me !== null && me.role !== "classroom"); // swipe right = back (a class tablet has no school page)
  // While the sound is armed ("Start duty") this teacher or class tablet is on duty in the own classes: report it so that the pickup report can name who was on duty.
  useEffect(() => {
    if (!sound.armed || !me || leadership || me.classIds.length === 0) return;
    const ping = () => void recordDuty({ schoolId, classIds: me.classIds.slice(0, 30) }).catch(() => undefined);
    ping();
    const i = setInterval(ping, 4 * 60_000);
    return () => clearInterval(i);
  }, [sound.armed, me, leadership, schoolId]);

  if (denied || (me && !leadership && me.role !== "teacher" && me.role !== "classroom")) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!me || !reqs) return <Skeleton />;
  const waiting = reqs.filter((r) => r.status === "scanned" && !stale(r));
  // Everything that left the class today stays listed (also after the gate handed the child over).
  const left = today.filter((r) => r.status === "sent_to_locker" || r.status === "handed_over").sort((a, b) => (a.sentMs || a.scannedMs) - (b.sentMs || b.scannedMs));
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const isHere = (k: Kid) => k.presentAtMs >= midnight;
  const present = kids.filter(isHere);
  const shown = tab === "scanned" ? waiting : tab === "sent_to_locker" ? left : [];
  const time = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

  return (
    <main className="wide">
      <div className="hdr">
        <h1>{t("title")}</h1>
        {classNames.length > 0 && <p className="sub">{t("classes", { names: classNames.join(", ") })}</p>}
      </div>
      <DutyBar sound={sound} />
      <div className="actions">
        <button className={tab === "scanned" ? "btn" : "btn ghost"} onClick={() => setTab("scanned")}>{t("waiting")} ({waiting.length})</button>
        <button className={tab === "sent_to_locker" ? "btn" : "btn ghost"} onClick={() => setTab("sent_to_locker")}>{t("left")} ({left.length})</button>
        {presenceOn && <button className={tab === "present" ? "btn" : "btn ghost"} onClick={() => setTab("present")}>{t("presentTab", { count: present.length })}</button>}
      </div>
      {error && <p role="alert" className="err">{t("error")}</p>}
      {tab === "present" && presenceOn && (
        <div className="rows">
          {kids.length === 0 && <p className="muted">{t("presentEmpty")}</p>}
          {[...kids].sort((a, b) => Number(isHere(b)) - Number(isHere(a)) || a.name.localeCompare(b.name)).map((k) => (
            <div className={`row${isHere(k) ? " here" : " away"}`} key={k.id}>
              <span className="name">{k.name}</span>
              <span className="cls">{k.className}</span>
              <button className={isHere(k) ? "btn ghost" : "btn"} onClick={() => { setError(false); setPresence({ schoolId, childId: k.id, present: !isHere(k) }).catch(() => setError(true)); }}>{isHere(k) ? t("markAbsent") : t("markPresent")}</button>
            </div>
          ))}
        </div>
      )}
      {tab !== "present" && shown.length === 0 && <p className="muted">{tab === "scanned" ? t("emptyWaiting") : t("emptyLeft")}</p>}
      <div className="rows">
        {tab !== "present" && shown.map((r) => (
          <div className={`row${overdue(r) ? " alert" : ""}`} key={r.id}>
            <span className="name">{overdue(r) && <span className="bell" aria-hidden="true">🔔</span>}{r.childName}</span>
            <span className="cls">{r.className}</span>
            {tab === "scanned" ? (
              <button className="btn" onClick={() => { setError(false); markSentToLocker({ schoolId, requestId: r.id }).catch(() => setError(true)); }}>{t("sendToLocker")}</button>
            ) : (
              r.status === "handed_over" ? (
                <span className="ok">{t("passedGate", { time: time(r.handedMs || r.scannedMs) })}</span>
              ) : (
                <button className="btn ghost" onClick={() => { if (window.confirm(t("confirmReturn", { name: r.childName }))) { setError(false); returnToClass({ schoolId, requestId: r.id }).catch(() => setError(true)); } }}>{t("returnToClass")}</button>
              )
            )}
            <span className="meta">{r.advance && !r.arrived ? <strong className="adv">{t("advComing")} · </strong> : r.advance ? <strong className="ok">{t("advAtGate")} · </strong> : null}{t("pickedBy", { who: tr(r.relation), name: r.requesterName })} · {tab === "scanned" ? time(r.scannedMs) : t("sentAt", { time: time(r.sentMs || r.scannedMs) })}</span>
          </div>
        ))}
      </div>
    </main>
  );
}
