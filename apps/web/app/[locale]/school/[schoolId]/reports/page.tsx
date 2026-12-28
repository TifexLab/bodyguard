"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { db } from "@/firebase/client";
import { getPickupReport, saveReportSettings, sendReportNow, type ReportRow } from "@/firebase/api";
import { useMember } from "@/components/useMember";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";
import { Skeleton } from "@/components/Skeleton";

const LEADERSHIP = ["director", "deputy", "assistant"];
const TZ = "Europe/Bratislava";
const DAY = 86_400_000;
const dayOf = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const stamp = (ms: number | null) => (ms ? new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, dateStyle: "short", timeStyle: "short" }).format(new Date(ms)) : "");
const csvCell = (v: string) => (/[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Pickup report: who asked, who sent the child to the cloakroom, who was on duty, who handed it over, and whether the parent confirmed. */
export default function ReportsPage() {
  const t = useTranslations("Reports");
  const tr = useTranslations("Relations");
  const locale = useLocale();
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user, me, denied } = useMember(schoolId);
  const leadership = me !== null && (me.admin || LEADERSHIP.includes(me.role));
  const allowed = me !== null && (leadership || me.role === "teacher" || me.role === "classroom");

  const [from, setFrom] = useState(() => dayOf(Date.now() - 6 * DAY));
  const [to, setTo] = useState(() => dayOf(Date.now()));
  const [classId, setClassId] = useState("");
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [state, setState] = useState<"idle" | "loading" | "error" | "badPeriod">("idle");

  // The classes to choose from: all of them for leadership, the own ones for a teacher.
  useEffect(() => {
    if (!user || !me || !allowed) return;
    const own = me.classIds;
    const load = leadership
      ? getDocs(collection(db, "schools", schoolId, "classes")).then((s) => s.docs.map((d) => ({ id: d.id, name: String(d.get("name") ?? "") })))
      : Promise.all(own.slice(0, 30).map((id) => getDoc(doc(db, "schools", schoolId, "classes", id)).then((d) => ({ id, name: String(d.get("name") ?? "") }))));
    load.then((list) => setClasses(list.filter((c) => c.name).sort((a, b) => a.name.localeCompare(b.name, locale, { numeric: true }))), () => undefined);
  }, [user, me, allowed, leadership, schoolId, locale]);

  const run = useCallback(async (f: string, tt: string, c: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || !/^\d{4}-\d{2}-\d{2}$/.test(tt) || tt < f || (Date.parse(tt) - Date.parse(f)) / DAY > 365) { setState("badPeriod"); return; }
    setState("loading");
    try {
      const r = await getPickupReport({ schoolId, from: f, to: tt, ...(c ? { classId: c } : {}) });
      setRows(r.rows);
      setTruncated(r.truncated);
      setState("idle");
    } catch { setState("error"); }
  }, [schoolId]);

  // The first view: the last 7 days.
  useEffect(() => { if (user && allowed && rows === null && state === "idle") void run(from, to, classId); }, [user, allowed]); // eslint-disable-line react-hooks/exhaustive-deps

  const preset = (days: number) => { const f = dayOf(Date.now() - (days - 1) * DAY), tt = dayOf(Date.now()); setFrom(f); setTo(tt); void run(f, tt, classId); };

  const stats = useMemo(() => {
    const r = rows ?? [];
    const handed = r.filter((x) => x.status === "handed_over");
    return { total: r.length, handed: handed.length, open: r.length - handed.length, teacher: handed.filter((x) => x.teacherUnconfirmed).length, parent: handed.filter((x) => !x.receivedAtMs).length };
  }, [rows]);

  const csv = () => {
    const cols = t.raw("cols") as string[];
    const status = (s: string) => (t.has(`status.${s}`) ? t(`status.${s}`) : s);
    const lines = [cols.map(csvCell).join(";")];
    for (const r of rows ?? []) {
      lines.push([
        stamp(r.requestedAtMs), r.childName, r.className, r.requesterName, r.relation ? tr(r.relation) : "", r.advance ? t("advance") : "", status(r.status),
        stamp(r.scannedAtMs), r.dutyNames.join(", "),
        stamp(r.sentAtMs), r.sentBy + (r.sentViaChip ? ` (${t("byChip")})` : ""),
        stamp(r.handedAtMs), r.handedBy + (r.handedViaChip ? ` (${t("byChip")})` : ""),
        r.handedAtMs ? (r.teacherUnconfirmed ? t("yes") : t("no")) : "", r.handedAtMs ? (r.receivedAtMs ? stamp(r.receivedAtMs) : t("no")) : "",
      ].map(csvCell).join(";"));
    }
    const blob = new Blob([`\uFEFF${lines.join("\r\n")}\r\n`], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `kidgate-report-${from}-${to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };

  if (denied || (me && !allowed)) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!me) return <Skeleton />;

  return (
    <main className="wide">
      <BackLink href={`/school/${schoolId}/administration`} />
      <div className="hdr no-print"><h1>{t("title")}</h1><p className="sub">{t("intro")}</p></div>
      <h1 className="print-only">{t("title")} {from} – {to}</h1>

      <section className="card no-print">
        <div className="report-filters">
          <label>{t("from")}<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>{t("to")}<input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
          {classes.length > 0 && (
            <label>{t("class")}
              <select value={classId} onChange={(e) => setClassId(e.target.value)}>
                <option value="">{t("allClasses")}</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="actions">
          <button className="btn" disabled={state === "loading"} onClick={() => void run(from, to, classId)}>{t("show")}</button>
          <button className="btn ghost" onClick={() => preset(1)}>{t("today")}</button>
          <button className="btn ghost" onClick={() => preset(7)}>{t("last7")}</button>
          <button className="btn ghost" onClick={() => preset(30)}>{t("last30")}</button>
        </div>
        <div className="actions">
          <button className="btn ghost" disabled={!rows || rows.length === 0} onClick={csv}>{t("csv")}</button>
          <button className="btn ghost" disabled={!rows || rows.length === 0} onClick={() => window.print()}>{t("print")}</button>
        </div>
        {state === "loading" && <p className="muted" role="status">{t("loading")}</p>}
        {state === "error" && <p role="alert" className="err">{t("error")}</p>}
        {state === "badPeriod" && <p role="alert" className="err">{t("badPeriod")}</p>}
      </section>

      {rows && (
        <>
          <div className="report-stats">
            {([["sumTotal", stats.total, false], ["sumHanded", stats.handed, false], ["sumOpen", stats.open, false], ["sumTeacher", stats.teacher, stats.teacher > 0], ["sumParent", stats.parent, false]] as const).map(([k, v, warn]) => (
              <div className={`stat${warn ? " warn" : ""}`} key={k}><strong>{v}</strong><span>{t(k)}</span></div>
            ))}
          </div>
          {truncated && <p className="muted">{t("truncated")}</p>}
          {rows.length === 0 && <p className="muted">{t("empty")}</p>}
          <div className="report-list">
            {rows.map((r) => {
              const handed = r.status === "handed_over";
              return (
                <article className="card report-row" key={r.id}>
                  <div className="report-head">
                    <strong>{r.childName}</strong><span className="muted"> · {r.className}</span>
                    <span className="report-status">{t.has(`status.${r.status}`) ? t(`status.${r.status}`) : r.status}</span>
                  </div>
                  <dl className="report-grid">
                    <div><dt>{t("requestedBy")}</dt><dd>{r.relation ? tr(r.relation) : ""} {r.requesterName}<br /><span className="muted">{stamp(r.requestedAtMs)}{r.advance ? ` · ${t("advance")}` : ""}</span></dd></div>
                    <div><dt>{t("scan")}</dt><dd>{r.scannedAtMs ? <>{stamp(r.scannedAtMs)}{r.scannedBy && <><br /><span className="muted">{r.scannedBy}</span></>}</> : t("none")}</dd></div>
                    <div><dt>{t("duty")}</dt><dd>{r.dutyNames.length > 0 ? r.dutyNames.join(", ") : <span className="muted">{t("dutyNone")}</span>}</dd></div>
                    <div><dt>{t("cloakroom")}</dt><dd>{r.sentAtMs ? <>{stamp(r.sentAtMs)}<br /><span className="muted">{r.sentBy}{r.sentViaChip ? ` (${t("byChip")})` : ""}</span></> : t("none")}</dd></div>
                    <div><dt>{t("gate")}</dt><dd>{r.handedAtMs ? <>{stamp(r.handedAtMs)}<br /><span className="muted">{r.handedBy}{r.handedViaChip ? ` (${t("byChip")})` : ""}</span>{r.teacherUnconfirmed && <><br /><span className="warn-text">{t("noTeacher")}</span></>}</> : t("none")}</dd></div>
                    <div><dt>{t("parentReceipt")}</dt><dd>{handed ? (r.receivedAtMs ? <span className="ok">{t("confirmed", { time: stamp(r.receivedAtMs) })}</span> : <span className="warn-text">{t("notConfirmed")}</span>) : t("none")}</dd></div>
                  </dl>
                </article>
              );
            })}
          </div>
        </>
      )}

      {leadership && <WeeklySettings schoolId={schoolId} />}
    </main>
  );
}

/** Leadership: the weekly report by e-mail (recipients and on/off), and a button that sends the last 7 days right away. */
function WeeklySettings({ schoolId }: { schoolId: string }) {
  const t = useTranslations("Reports");
  const locale = useLocale();
  const [loaded, setLoaded] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "saved" | "error" | "sent" | "sendError">("idle");
  const [sentTo, setSentTo] = useState(0);

  useEffect(() => {
    getDoc(doc(db, "schools", schoolId, "reportSettings", "weekly")).then((s) => {
      setEnabled(s.get("enabled") === true);
      setText(((s.get("recipients") as string[] | undefined) ?? []).join("\n"));
      setLoaded(true);
    }, () => setLoaded(true));
  }, [schoolId]);

  const recipients = () => text.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  async function save(on = enabled) {
    setState("busy");
    try { const r = await saveReportSettings({ schoolId, enabled: on, recipients: recipients(), lang: locale }); setEnabled(r.enabled); setText(r.recipients.join("\n")); setState("saved"); return true; }
    catch { setEnabled(!on); setState("error"); return false; }
  }
  async function now() {
    if (!(await save())) return;
    setState("busy");
    try { const r = await sendReportNow({ schoolId }); setSentTo(r.sent); setState("sent"); } catch { setState("sendError"); }
  }
  if (!loaded) return null;
  return (
    <section className="card no-print" style={{ marginTop: 16 }}>
      <h2>{t("weeklyTitle")}</h2>
      <p className="muted">{t("weeklyHint")}</p>
      <div className="setting-row" style={{ padding: 0 }}>
        <span className="setting-name" style={{ cursor: "default" }}>{t("weeklyOn")}</span>
        <button type="button" role="switch" aria-checked={enabled} aria-label={t("weeklyOn")} className={`sw${enabled ? " on" : ""}`} aria-busy={state === "busy"} disabled={state === "busy"} onClick={() => { const on = !enabled; setEnabled(on); void save(on); }}><span /></button>
      </div>
      <label>{t("recipients")}<textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="riaditel@skola.sk" style={{ width: "100%", font: "inherit", color: "inherit", background: "var(--surface-2)", border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px" }} /></label>
      <div className="actions">
        <button className="btn" aria-busy={state === "busy"} disabled={state === "busy"} onClick={() => void save()}>{t("save")}</button>
        <button className="btn ghost" aria-busy={state === "busy"} disabled={state === "busy"} onClick={() => void now()}>{t("sendNow")}</button>
      </div>
      {state === "saved" && <p role="status" className="ok">{t("saved")}</p>}
      {state === "error" && <p role="alert" className="err">{t("saveError")}</p>}
      {state === "sent" && <p role="status" className="ok">{t("sentNow", { n: sentTo })}</p>}
      {state === "sendError" && <p role="alert" className="err">{t("sendNowError")}</p>}
    </section>
  );
}
