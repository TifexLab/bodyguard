"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import QRCode from "qrcode";
import { collection, onSnapshot, query, where, type Timestamp } from "firebase/firestore";
import { db } from "@/firebase/client";
import { doc, getDoc } from "firebase/firestore";
import { announcePickup, arrivePickup, cancelPickup, confirmReceived, createPickup } from "@/firebase/api";
import { useMember } from "./useMember";
import { useMyChildren } from "./useMyChildren";
import { useHandoverBell } from "./useHandoverBell";
import { NotificationToggle } from "./NotificationToggle";
import { Link } from "@/i18n/navigation";

type Child = { id: string; name: string; className: string };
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
  const children: Child[] = (mine ?? []).filter((c) => c.status === "active").map((c) => ({ id: c.id, name: `${c.firstName} ${c.lastName}`.trim(), className: c.className }));
  const [reqs, setReqs] = useState<Req[]>([]);
  const [relation, setRelation] = useState<string | null | undefined>(undefined); // from the profile; null = not set
  const [now, setNow] = useState(() => Date.now());
  const [mode, setMode] = useState<"off" | "gate" | "qr">("off"); // advance pickup, set by the school
  const [qrs, setQrs] = useState<Record<string, Qr>>({});
  const [images, setImages] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);

  useHandoverBell(reqs, user?.uid);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  useEffect(() => {
    if (!user) return;
    getDoc(doc(db, "users", user.uid)).then((s) => setRelation(s.get("relation") ?? null), () => setRelation(null));
  }, [user]);

  useEffect(() => {
    if (!user || !me) return;
    getDoc(doc(db, "schools", schoolId)).then((sn) => { const m = sn.get("settings.advancePickup"); setMode(m === "gate" || m === "qr" ? m : "off"); }, () => setMode("off"));
  }, [user, me, schoolId]);

  useEffect(() => {
    if (!user || !me) return;
    const un2 = onSnapshot(query(collection(db, "schools", schoolId, "pickupRequests"), where("viewerIds", "array-contains", user.uid)), (s) =>
      setReqs(s.docs.map((d) => ({
        id: d.id, childId: d.get("childId"), childName: d.get("childName"), className: d.get("className"), batchId: d.get("batchId"), relation: d.get("relation"), status: d.get("status"),
        expiresMs: (d.get("tokenExpiresAt") as Timestamp | null)?.toMillis() ?? 0, requestedMs: (d.get("requestedAt") as Timestamp | null)?.toMillis() ?? Date.now(), received: !!d.get("receivedConfirmedAt"), by: d.get("requestedBy"),
        advance: d.get("advance") === true, arrived: d.get("arrived") === true, advExpMs: (d.get("advanceExpiresAt") as Timestamp | null)?.toMillis() ?? 0, expired: d.get("expired") === true,
      })).sort((a, b) => b.requestedMs - a.requestedMs).slice(0, 30)), () => undefined);
    return () => { un2(); };
  }, [user, me, schoolId]);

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
      QRCode.toDataURL(q.code, { margin: 1, width: 280, errorCorrectionLevel: "M" }).then((url) => setImages((m) => ({ ...m, [q.batchId]: url })));
    }
  }, [qrs, images]);

  const advWaiting = (r: Req) => r.advance && !r.arrived && (r.status === "scanned" || r.status === "sent_to_locker") && r.advExpMs > now;
  const live = (r: Req) => ((r.status === "scanned" || r.status === "sent_to_locker") && !(r.advance && !r.arrived && r.advExpMs <= now)) || (r.status === "created" && r.expiresMs > now);
  const busyChildren = new Set(reqs.filter(live).map((r) => r.childId));
  const busyBy = (id: string) => reqs.find((r) => live(r) && r.childId === id);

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
      setError(c === "functions/already-exists" ? "exists" : c === "functions/failed-precondition" ? "profile" : "generic");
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
      setError(c === "functions/already-exists" ? "exists" : c === "functions/failed-precondition" ? "profile" : "generic");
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
  const batches = [...new Set(reqs.map((r) => r.batchId))];
  const time = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

  if (denied || !me) return null;
  const free = children.filter((c) => !busyChildren.has(c.id));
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
          {relation === null ? (
            <p role="alert" className="err">{t("needRelation")} <Link href="/profile">{t("openProfile")}</Link></p>
          ) : relation ? (
            <p className="muted">{t("pickingAs", { who: tr(relation) })} <Link href="/profile">{t("change")}</Link></p>
          ) : null}
          {free.length > 1 && (
            <label className="check">
              <input type="checkbox" checked={allChosen} onChange={() => setPicked(allChosen ? [] : free.map((c) => c.id))} />
              {t("selectAll")}
            </label>
          )}
          <div className="list">
            {children.map((c) => {
              const off = busyChildren.has(c.id);
              const on = chosen.includes(c.id);
              return (
                <label key={c.id} className={`pick${on ? " on" : ""}${off ? " off" : ""}`}>
                  <input type="checkbox" checked={on} disabled={off} onChange={() => toggle(c.id)} />
                  <span><strong>{c.name}</strong> <span className="muted">· {c.className}{off ? ` · ${busyBy(c.id) && busyBy(c.id)!.by !== user?.uid ? t("alreadyRequestedBy", { who: tr(busyBy(c.id)!.relation) }) : t("alreadyRequested")}` : ""}</span></span>
                </label>
              );
            })}
          </div>
          <button className="btn" disabled={busy || !relation || chosen.length === 0} onClick={() => request(chosen)}>
            {chosen.length === 0 ? t("pickChildren") : t("pickUpChosen", { count: chosen.length })}
          </button>
          {chosen.length > 1 && <p className="muted">{t("oneQr")}</p>}
          {mode !== "off" && (
            <div style={{ display: "grid", gap: 6 }}>
              <button className="btn ghost" disabled={busy || !relation || chosen.length === 0} onClick={() => announce(chosen)}>{t("prepare")}</button>
              <span className="muted">{t(mode === "qr" ? "prepareHintQr" : "prepareHintGate")}</span>
            </div>
          )}
        </>
      )}
      {children.length > 0 && <NotificationToggle parent />}
      {batches.map((b) => {
        const rs = reqs.filter((r) => r.batchId === b);
        const q = qrs[b];
        const showQr = q && (rs.some((r) => r.status === "created") || rs.some(advWaiting)) && q.expiresAtMs > now;
        const waitingAdv = rs.some(advWaiting);
        return (
          <div className="card" key={b}>
            {showQr && (
              <div style={{ display: "grid", gap: 8, justifyItems: "center" }}>
                {images[b] ? <img src={images[b]} alt={t("qrAlt")} width={240} height={240} style={{ background: "#fff", borderRadius: 12, padding: 8 }} /> : null}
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
                    <button className="btn" disabled={busy} onClick={() => atGate(b)}>{t("atGate")}</button>
                    <button className="btn ghost" onClick={() => cancelPickup({ schoolId, batchId: b }).catch(() => setError("generic"))}>{t("cancel")}</button>
                  </div>
                )}
              </div>
            )}
            {rs.map((r) => (
              <div key={r.id} className="actions" style={{ justifyContent: "space-between" }}>
                <span><strong>{r.childName}</strong> <span className="muted">· {r.className} · {tr(r.relation)} · {time(r.requestedMs)}</span></span>
                <span className={r.status === "handed_over" ? "ok" : "muted"}>{r.status === "handed_over" && r.received ? t("st.received") : status(r)}</span>
                {r.status === "handed_over" && !r.received && r.by === user?.uid && (
                  <button className="btn" disabled={busy} onClick={() => received([r.id])}>{t("confirmReceived")}</button>
                )}
              </div>
            ))}
            {rs.filter((r) => r.status === "handed_over" && !r.received && r.by === user?.uid).length > 1 && (
              <button className="btn" disabled={busy} onClick={() => received(rs.filter((r) => r.status === "handed_over" && !r.received && r.by === user?.uid).map((r) => r.id))}>{t("confirmReceivedAll")}</button>
            )}
          </div>
        );
      })}
    </section>
  );
}
