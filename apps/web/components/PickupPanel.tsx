"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { collection, onSnapshot, query, where, type Timestamp } from "firebase/firestore";
import { db } from "@/firebase/client";
import { doc, getDoc } from "firebase/firestore";
import { announcePickup, arrivePickup, cancelPickup, confirmReceived, createPickup } from "@/firebase/api";
import { useMember } from "./useMember";
import { useMyChildren } from "./useMyChildren";
import { useHandoverBell } from "./useHandoverBell";
import { Link } from "@/i18n/navigation";

// Finished requests disappear from the parent view after 48 hours.
const H48 = 48 * 3600 * 1000;
// Events older than this are folded into a collapsed "older" list.
const H5 = 5 * 3600 * 1000;
type Child = { id: string; name: string; className: string; presentAtMs: number };
type Req = { id: string; childId: string; childName: string; className: string; batchId: string; relation: string; status: string; expiresMs: number; requestedMs: number; received: boolean; by: string; advance: boolean; arrived: boolean; advExpMs: number; expired: boolean };
type Qr = { batchId: string; code: string; expiresAtMs: number };
const store = (k: string, v?: string) => { try { if (v === undefined) return sessionStorage.getItem(k) ?? localStorage.getItem(k); k.startsWith("qr:") ? sessionStorage.setItem(k, v) : localStorage.setItem(k, v); } catch { /* storage may be blocked */ } return null; };

/**
 * Pickup for one school: tick one, several or all children, get one QR for the ticked children and follow
 * the live status of every request. Shown on the home page; `hideEmpty` hides it for staff without children.
 */
export function PickupPanel({ schoolId, schoolName, hideEmpty = false }: { schoolId: string; schoolName?: string; hideEmpty?: boolean }) {
  const t = useTranslations("Pickup");
  const tr = useTranslations("Relations");
  const locale = useLocale();
  const { user, me, denied } = useMember(schoolId);
  const mine = useMyChildren(schoolId, user?.uid, !!me);
  const children: Child[] = (mine ?? []).filter((c) => c.status === "active").map((c) => ({ id: c.id, name: `${c.firstName} ${c.lastName}`.trim(), className: c.className, presentAtMs: c.presentAtMs }));
  const [reqs, setReqs] = useState<Req[]>([]);
  const [relation, setRelation] = useState<string | null | undefined>(undefined); // from the profile; null = not set (changed in the header menu)
  const [now, setNow] = useState(() => Date.now());
  const [mode, setMode] = useState<"off" | "gate" | "qr">("off"); // advance pickup, set by the school
  const [fromTime, setFromTime] = useState<string | null>(null); // school switch: pickup is possible only from this time of day (Europe/Bratislava)
  const [presenceOn, setPresenceOn] = useState(false); // school switch: only children checked in to the class can be requested
  const [qrs, setQrs] = useState<Record<string, Qr>>({});
  const [images, setImages] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [listenKey, setListenKey] = useState(0); // bumped to restart the Firestore listener after an error
  const [drawTry, setDrawTry] = useState(0); // bumped to retry drawing a QR image after a failure
  const [picked, setPicked] = useState<string[]>([]);

  useHandoverBell(reqs, user?.uid);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  useEffect(() => {
    if (!user) return;
    getDoc(doc(db, "users", user.uid)).then((s) => setRelation(s.get("relation") ?? null), () => setRelation(null));
  }, [user]);

  useEffect(() => {
    if (!user || !me) return;
    getDoc(doc(db, "schools", schoolId)).then((sn) => { const m = sn.get("settings.advancePickup"); setMode(m === "gate" || m === "qr" ? m : "off"); setPresenceOn(sn.get("settings.presenceTracking") === true); const ft = sn.get("settings.pickupFromTime"); setFromTime(sn.get("settings.pickupFromEnabled") === true ? (typeof ft === "string" && /^\d\d:\d\d$/.test(ft) ? ft : "14:30") : null); }, () => setMode("off"));
  }, [user, me, schoolId]);

  useEffect(() => {
    if (!user || !me) return;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const un2 = onSnapshot(query(collection(db, "schools", schoolId, "pickupRequests"), where("viewerIds", "array-contains", user.uid)), (s) =>
      setReqs(s.docs.map((d) => ({
        id: d.id, childId: d.get("childId"), childName: d.get("childName"), className: d.get("className"), batchId: d.get("batchId"), relation: d.get("relation"), status: d.get("status"),
        expiresMs: (d.get("tokenExpiresAt") as Timestamp | null)?.toMillis() ?? 0, requestedMs: (d.get("requestedAt") as Timestamp | null)?.toMillis() ?? Date.now(), received: !!d.get("receivedConfirmedAt"), by: d.get("requestedBy"),
        advance: d.get("advance") === true, arrived: d.get("arrived") === true, advExpMs: (d.get("advanceExpiresAt") as Timestamp | null)?.toMillis() ?? 0, expired: d.get("expired") === true,
      })).sort((a, b) => b.requestedMs - a.requestedMs).slice(0, 30)), () => {
        // A failed listener never recovers by itself and the list would stay stale until a reload: start it again shortly.
        retry = setTimeout(() => setListenKey((k) => k + 1), 2000);
      });
    return () => { un2(); if (retry) clearTimeout(retry); };
  }, [user, me, schoolId, listenKey]);

  // Restore a still valid QR after a reload (the secret is kept only in this browser session).
  useEffect(() => {
    const out: Record<string, Qr> = {};
    for (const r of reqs) {
      if (out[r.batchId]) continue;
      const raw = store(`qr:${r.batchId}`);
      if (raw) try { out[r.batchId] = JSON.parse(raw); } catch { /* ignore */ }
    }
    setQrs((q) => ({ ...out, ...q }));
  }, [reqs]);

  useEffect(() => {
    for (const q of Object.values(qrs)) {
      if (images[q.batchId]) continue;
      // The QR library is loaded only when a code has to be drawn, not with the home page.
      import("qrcode").then(({ default: QRCode }) => QRCode.toDataURL(q.code, { margin: 1, width: 280, errorCorrectionLevel: "M" })).then((url) => setImages((m) => ({ ...m, [q.batchId]: url })))
        // The lazy chunk can fail to load (flaky network, a new deploy): try again instead of leaving the card without a code.
        .catch(() => { setTimeout(() => setDrawTry((n) => n + 1), 1500); });
    }
  }, [qrs, images, drawTry]);

  const advWaiting = (r: Req) => r.advance && !r.arrived && (r.status === "scanned" || r.status === "sent_to_locker") && r.advExpMs > now;
  const live = (r: Req) => ((r.status === "scanned" || r.status === "sent_to_locker") && !(r.advance && !r.arrived && r.advExpMs <= now)) || (r.status === "created" && r.expiresMs > now);
  const busyChildren = new Set(reqs.filter(live).map((r) => r.childId));

  async function request(childIds: string[]) {
    setBusy(true);
    setError(null);
    try {
      const q = await createPickup({ schoolId, childIds });
      store(`qr:${q.batchId}`, JSON.stringify(q));
      setQrs((m) => ({ ...m, [q.batchId]: q }));
      setPicked([]);
    } catch (err) {
      const c = (err as { code?: string }).code;
      setError(c === "functions/already-exists" ? "exists" : c === "functions/failed-precondition" ? ((err as { message?: string }).message ?? "").startsWith("child_not_present") ? "notPresent" : ((err as { message?: string }).message ?? "").startsWith("too_early") ? "tooEarly" : "profile" : "generic");
    }
    setBusy(false);
  }

  async function announce(childIds: string[]) {
    setBusy(true);
    setError(null);
    try {
      await announcePickup({ schoolId, childIds });
      setPicked([]);
    } catch (err) {
      const c = (err as { code?: string }).code;
      setError(c === "functions/already-exists" ? "exists" : c === "functions/failed-precondition" ? ((err as { message?: string }).message ?? "").startsWith("child_not_present") ? "notPresent" : ((err as { message?: string }).message ?? "").startsWith("too_early") ? "tooEarly" : "profile" : "generic");
    }
    setBusy(false);
  }

  async function atGate(batchId: string) {
    setBusy(true);
    setError(null);
    try {
      const r = await arrivePickup({ schoolId, batchId });
      if (r.mode === "qr" && r.code && r.expiresAtMs) {
        const q = { batchId, code: r.code, expiresAtMs: r.expiresAtMs };
        store(`qr:${batchId}`, JSON.stringify(q));
        setImages((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== batchId)));
        setQrs((m) => ({ ...m, [batchId]: q }));
      }
    } catch { setError("generic"); }
    setBusy(false);
  }

  async function received(ids: string[]) {
    setBusy(true);
    setError(null);
    try { await Promise.all(ids.map((requestId) => confirmReceived({ schoolId, requestId }))); } catch { setError("generic"); }
    setBusy(false);
  }

  const fmt = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const status = (r: Req) => r.advance && r.status === "cancelled" ? t(r.expired ? "st.advExpired" : "st.cancelled")
    : r.advance && !r.arrived && r.status === "scanned" ? t(r.advExpMs > now ? "st.advScanned" : "st.advExpired")
    : r.advance && !r.arrived && r.status === "sent_to_locker" ? t("st.advLocker")
    : r.advance && r.arrived && r.status === "scanned" ? t("st.arrived") : r.status === "created" ? (r.expiresMs > now ? t("st.created", { left: fmt(r.expiresMs - now) }) : t("st.expired")) : t(`st.${r.status}`);
  const shown = reqs.filter((r) => now - r.requestedMs < H48);
  const known = new Set(shown.map((r) => r.batchId));
  // A code that was just created is shown at once, also when the Firestore snapshot has not listed its requests yet.
  const pending = Object.values(qrs).filter((q) => !known.has(q.batchId) && q.expiresAtMs > now).map((q) => q.batchId);
  const batches = [...known, ...pending];
  const time = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

  const isRecent = (b: string) => pending.includes(b) || shown.some((r) => r.batchId === b && (now - r.requestedMs < H5 || live(r)));
  if (denied) return null;
  if (!me || mine === null) return hideEmpty ? null : <section className="card"><p className="muted" role="status">{t("loading")}</p></section>;
  // A mark counts for today only (it expires at local midnight, like on the server).
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const absent = (c: Child) => presenceOn && c.presentAtMs < midnight;
  const tooEarly = (() => {
    if (!fromTime) return false;
    const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Bratislava", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now));
    const n = (k: string) => Number(p.find((x) => x.type === k)?.value ?? 0);
    return n("hour") * 60 + n("minute") < Number(fromTime.slice(0, 2)) * 60 + Number(fromTime.slice(3));
  })();
  const free = children.filter((c) => !busyChildren.has(c.id) && !absent(c));
  const chosen = picked.filter((id) => free.some((c) => c.id === id));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const allChosen = free.length > 0 && chosen.length === free.length;
  if (hideEmpty && children.length === 0 && reqs.length === 0) return null;

  return (
    <section className="card" style={{ gap: 14 }}>
      <div>
        <h2>{t("title")}</h2>
        {schoolName && <p className="sub">{schoolName}</p>}
      </div>
      {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
      {children.length === 0 ? (
        <p className="muted">{t("noChildren")} <Link href={`/school/${schoolId}/my-children`}>{t("addChild")}</Link></p>
      ) : (
        <>
          {tooEarly && fromTime && <p className="muted">{t("fromNote", { time: fromTime })}</p>}
          {relation === null && <p role="alert" className="err">{t("needRelation")} <Link href="/profile">{t("openProfile")}</Link></p>}
          {free.length > 1 && (
            <label className="check">
              <input type="checkbox" checked={allChosen} onChange={() => setPicked(allChosen ? [] : free.map((c) => c.id))} />
              {t("selectAll")}
            </label>
          )}
          <div className="list">
            {children.map((c) => {
              const away = absent(c) && !busyChildren.has(c.id);
              const off = busyChildren.has(c.id) || away;
              const on = chosen.includes(c.id);
              return (
                <label key={c.id} className={`pick${on ? " on" : ""}${off ? " off" : ""}`}>
                  <input type="checkbox" checked={on} disabled={off} onChange={() => toggle(c.id)} />
                  <span className="nm">{c.name}{away && <><br /><span className="muted small">{t("notInClass")}</span></>}</span>
                </label>
              );
            })}
          </div>
          <button className="btn" aria-busy={busy} disabled={busy || !relation || chosen.length === 0 || tooEarly} onClick={() => request(chosen)}>
            {chosen.length === 0 ? t("pickChildren") : t("pickUpChosen", { count: chosen.length })}
          </button>
          {mode !== "off" && (
            <div className="prep">
              <button className="btn ghost" aria-busy={busy} disabled={busy || !relation || chosen.length === 0 || tooEarly} onClick={() => announce(chosen)}>{t("prepare")}</button>
              <details className="tip"><summary aria-label={t("info")}>i</summary><p className="muted">{t(mode === "qr" ? "prepareHintQr" : "prepareHintGate")}</p></details>
            </div>
          )}
        </>
      )}
      {(() => {
      const renderBatch = (b: string) => {
        const rs = shown.filter((r) => r.batchId === b);
        const q = qrs[b];
        const showQr = q && (rs.some((r) => r.status === "created") || rs.some(advWaiting) || rs.length === 0) && q.expiresAtMs > now;
        const waitingAdv = rs.some(advWaiting);
        return (
          <div className="card" key={b}>
            {showQr && (
              <div style={{ display: "grid", gap: 8, justifyItems: "center" }}>
                {images[b] ? <img src={images[b]} alt={t("qrAlt")} width={240} height={240} style={{ background: "#fff", borderRadius: 12, padding: 8 }} /> : <div role="status" aria-label={t("loading")} style={{ width: 256, height: 256, background: "#fff", borderRadius: 12, opacity: 0.35 }} />}
                <strong>{t("validFor", { left: fmt(q.expiresAtMs - now) })}</strong>
                <span className="muted">{t("holdToReader")}</span>
                <button className="btn ghost" onClick={() => cancelPickup({ schoolId, batchId: b }).catch(() => setError("generic"))}>{t("cancel")}</button>
              </div>
            )}
            {waitingAdv && (
              <div style={{ display: "grid", gap: 8 }}>
                <span className="muted">{t("advHint", { left: fmt(Math.max(...rs.filter(advWaiting).map((r) => r.advExpMs)) - now) })}</span>
                {!showQr && (
                  <div className="actions">
                    <button className="btn" aria-busy={busy} disabled={busy} onClick={() => atGate(b)}>{t("atGate")}</button>
                    <button className="btn ghost" onClick={() => cancelPickup({ schoolId, batchId: b }).catch(() => setError("generic"))}>{t("cancel")}</button>
                  </div>
                )}
              </div>
            )}
            {rs.map((r) => (
              <div key={r.id} className="req">
                <span className="nm">{r.childName}<span className="muted"> · {time(r.requestedMs)}{r.by !== user?.uid ? ` · ${tr(r.relation)}` : ""}</span></span>
                <span className={r.status === "handed_over" ? "ok" : "muted"}>{r.status === "handed_over" && r.received ? t("st.received") : status(r)}</span>
                {r.status === "handed_over" && !r.received && r.by === user?.uid && (
                  <button className="btn" aria-busy={busy} disabled={busy} onClick={() => received([r.id])}>{t("confirmReceived")}</button>
                )}
              </div>
            ))}
            {rs.filter((r) => r.status === "handed_over" && !r.received && r.by === user?.uid).length > 1 && (
              <button className="btn" aria-busy={busy} disabled={busy} onClick={() => received(rs.filter((r) => r.status === "handed_over" && !r.received && r.by === user?.uid).map((r) => r.id))}>{t("confirmReceivedAll")}</button>
            )}
          </div>
        );
      };
      const older = batches.filter((b) => !isRecent(b));
      return (
        <>
          {batches.filter(isRecent).map(renderBatch)}
          {older.length > 0 && (
            <details className="older">
              <summary>{t("older", { count: older.length })}</summary>
              <div style={{ display: "grid", gap: 12, marginTop: 12 }}>{older.map(renderBatch)}</div>
            </details>
          )}
        </>
      );
      })()}
    </section>
  );
}
