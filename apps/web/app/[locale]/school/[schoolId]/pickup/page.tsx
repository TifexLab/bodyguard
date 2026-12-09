"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import QRCode from "qrcode";
import { collection, onSnapshot, query, where, type Timestamp } from "firebase/firestore";
import { db } from "@/firebase/client";
import { doc, getDoc } from "firebase/firestore";
import { cancelPickup, createPickup } from "@/firebase/api";
import { useMember } from "@/components/useMember";
import { Link } from "@/i18n/navigation";

type Child = { id: string; name: string; className: string };
type Req = { id: string; childId: string; childName: string; className: string; batchId: string; relation: string; status: string; expiresMs: number; requestedMs: number };
type Qr = { batchId: string; code: string; expiresAtMs: number };
const store = (k: string, v?: string) => { try { if (v === undefined) return sessionStorage.getItem(k) ?? localStorage.getItem(k); k.startsWith("qr:") ? sessionStorage.setItem(k, v) : localStorage.setItem(k, v); } catch { /* storage may be blocked */ } return null; };

/** The parent asks to pick up a child: a one-time QR (a few minutes) and the live status of each request. */
export default function PickupPage() {
  const t = useTranslations("Pickup");
  const tr = useTranslations("Relations");
  const locale = useLocale();
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user, me, denied } = useMember(schoolId);
  const [children, setChildren] = useState<Child[]>([]);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [relation, setRelation] = useState<string | null | undefined>(undefined); // from the profile; null = not set
  const [now, setNow] = useState(() => Date.now());
  const [qrs, setQrs] = useState<Record<string, Qr>>({});
  const [images, setImages] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  useEffect(() => {
    if (!user) return;
    getDoc(doc(db, "users", user.uid)).then((s) => setRelation(s.get("relation") ?? null), () => setRelation(null));
  }, [user]);

  useEffect(() => {
    if (!user || !me) return;
    const col = collection(db, "schools", schoolId, "children");
    const un1 = onSnapshot(query(col, where("addedBy", "==", user.uid)), (s) =>
      setChildren(s.docs.filter((d) => d.get("status") === "active").map((d) => ({ id: d.id, name: `${d.get("firstName")} ${d.get("lastName")}`.trim(), className: d.get("className") ?? "" }))), () => undefined);
    const un2 = onSnapshot(query(collection(db, "schools", schoolId, "pickupRequests"), where("requestedBy", "==", user.uid)), (s) =>
      setReqs(s.docs.map((d) => ({
        id: d.id, childId: d.get("childId"), childName: d.get("childName"), className: d.get("className"), batchId: d.get("batchId"), relation: d.get("relation"), status: d.get("status"),
        expiresMs: (d.get("tokenExpiresAt") as Timestamp | null)?.toMillis() ?? 0, requestedMs: (d.get("requestedAt") as Timestamp | null)?.toMillis() ?? Date.now(),
      })).sort((a, b) => b.requestedMs - a.requestedMs).slice(0, 30)), () => undefined);
    return () => { un1(); un2(); };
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

  const live = (r: Req) => r.status === "scanned" || r.status === "sent_to_locker" || (r.status === "created" && r.expiresMs > now);
  const busyChildren = new Set(reqs.filter(live).map((r) => r.childId));

  async function request(childIds: string[]) {
    setBusy(true);
    setError(null);
    try {
      const q = await createPickup({ schoolId, childIds });
      store(`qr:${q.batchId}`, JSON.stringify(q));
      setQrs((m) => ({ ...m, [q.batchId]: q }));
    } catch (err) {
      const c = (err as { code?: string }).code;
      setError(c === "functions/already-exists" ? "exists" : c === "functions/failed-precondition" ? "profile" : "generic");
    }
    setBusy(false);
  }

  const fmt = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const status = (r: Req) => r.status === "created" ? (r.expiresMs > now ? t("st.created", { left: fmt(r.expiresMs - now) }) : t("st.expired")) : t(`st.${r.status}`);
  const batches = [...new Set(reqs.map((r) => r.batchId))];
  const time = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

  if (denied) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!me) return null;
  const free = children.filter((c) => !busyChildren.has(c.id));

  return (
    <main className="wide">
      <p><Link href={`/school/${schoolId}`}>{t("back")}</Link></p>
      <h1>{t("title")}</h1>
      {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
      {children.length === 0 ? (
        <p className="muted">{t("noChildren")} <Link href={`/school/${schoolId}/my-children`}>{t("addChild")}</Link></p>
      ) : (
        <div className="card">
          {relation === null ? (
            <p role="alert" className="err">{t("needRelation")} <Link href="/profile">{t("openProfile")}</Link></p>
          ) : relation ? (
            <p className="muted">{t("pickingAs", { who: tr(relation) })} <Link href="/profile">{t("change")}</Link></p>
          ) : null}
          {children.map((c) => (
            <button key={c.id} className="btn" disabled={busy || !relation || busyChildren.has(c.id)} onClick={() => request([c.id])}>
              {t("pickUp", { name: c.name })} <span className="muted">· {c.className}</span>
            </button>
          ))}
          {free.length > 1 && <button className="btn ghost" disabled={busy || !relation} onClick={() => request(free.map((c) => c.id))}>{t("pickUpAll")}</button>}
        </div>
      )}
      {batches.map((b) => {
        const rs = reqs.filter((r) => r.batchId === b);
        const q = qrs[b];
        const showQr = q && rs.some((r) => r.status === "created") && q.expiresAtMs > now;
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
            {rs.map((r) => (
              <div key={r.id} className="actions" style={{ justifyContent: "space-between" }}>
                <span><strong>{r.childName}</strong> <span className="muted">· {r.className} · {tr(r.relation)} · {time(r.requestedMs)}</span></span>
                <span className={r.status === "handed_over" ? "ok" : "muted"}>{status(r)}</span>
              </div>
            ))}
          </div>
        );
      })}
    </main>
  );
}
