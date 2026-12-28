"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { collection, onSnapshot, orderBy, query, type Timestamp } from "firebase/firestore";
import { db } from "@/firebase/client";
import { createReader, deleteReader, rotateReaderKey } from "@/firebase/api";
import { useMember } from "@/components/useMember";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";
import { Skeleton } from "@/components/Skeleton";

type Reader = { id: string; name: string; location: string; lastSeenMs: number | null; lastResult: string | null };
const LEADERSHIP = ["director", "deputy", "assistant"];
const ONLINE_MS = 5 * 60_000;
const endpoint = () => {
  const project = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "bodyguard-5a327";
  return process.env.NEXT_PUBLIC_USE_EMULATORS === "true"
    ? `http://127.0.0.1:5001/${project}/europe-west1/scanPickupToken`
    : `https://europe-west1-${project}.cloudfunctions.net/scanPickupToken`;
};

/** QR reader devices (ESP32 at the entrance) for leadership: create, show the key once, rotate, delete. */
export default function ReadersPage() {
  const t = useTranslations("Readers");
  const locale = useLocale();
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user, me, denied } = useMember(schoolId);
  const [readers, setReaders] = useState<Reader[] | null>(null);
  const [shown, setShown] = useState<{ name: string; key: string } | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const allowed = me !== null && (me.admin || LEADERSHIP.includes(me.role));
  useEffect(() => {
    if (!user || !allowed) return;
    const t0 = setInterval(() => setNow(Date.now()), 30_000);
    const off = onSnapshot(query(collection(db, "schools", schoolId, "readers"), orderBy("createdAt")), (s) =>
      setReaders(s.docs.map((d) => ({ id: d.id, name: String(d.get("name")), location: String(d.get("location") ?? "auto"), lastSeenMs: (d.get("lastSeenAt") as Timestamp | null)?.toMillis() ?? null, lastResult: d.get("lastResult") ?? null }))),
      () => setReaders([]));
    return () => { clearInterval(t0); off(); };
  }, [user, allowed, schoolId]);

  async function run(fn: () => Promise<void>) {
    setError(false);
    setBusy(true);
    try {
      await fn();
    } catch {
      setError(true);
    }
    setBusy(false);
  }

  function onCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const name = String(fd.get("name")).trim();
    const location = String(fd.get("location")) as "auto" | "class" | "gate";
    return run(async () => {
      const r = await createReader({ schoolId, name, location });
      setShown({ name, key: r.key });
      form.reset();
      const box = form.closest("details");
      if (box) box.open = false; // the key is shown at the top, the add form folds away
    });
  }

  if (denied || (me && !allowed)) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!me || !readers) return <Skeleton />;
  const when = (ms: number) => new Date(ms).toLocaleString(locale, { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });

  return (
    <main className="wide narrow">
      <BackLink href={`/school/${schoolId}/administration`} />
      <h1>{t("title")}</h1>
      {error && <p role="alert" className="err">{t("error")}</p>}
      {shown && (
        <div className="card cred" role="status">
          <strong>{t("keyFor", { name: shown.name })}</strong>
          <span className="muted">{t("keyHint")}</span>
          <code>{shown.key}</code>
          <div className="actions">
            <button className="btn ghost" onClick={() => navigator.clipboard?.writeText(shown.key).catch(() => undefined)}>{t("copy")}</button>
            <button className="btn ghost" onClick={() => setShown(null)}>{t("hide")}</button>
          </div>
        </div>
      )}
      <details className="acc add">
        <summary>
          <span><strong>+ {t("create")}</strong></span>
          <span className="arrow">›</span>
        </summary>
        <form className="acc-body" onSubmit={onCreate}>
          <p className="muted">{t("hint")}</p>
          <p className="muted">{t("endpoint")}: <code>{endpoint()}</code></p>
          <label>{t("name")}<input name="name" maxLength={40} placeholder={t("namePlaceholder")} required /></label>
          <label>{t("location")}
            <select name="location" defaultValue="auto">
              <option value="auto">{t("locations.auto")}</option>
              <option value="class">{t("locations.class")}</option>
              <option value="gate">{t("locations.gate")}</option>
            </select>
          </label>
          <span className="muted">{t("locationHint")}</span>
          <button className="btn" aria-busy={busy} disabled={busy}>{t("create")}</button>
        </form>
      </details>
      {readers.length === 0 && <p className="muted">{t("empty")}</p>}
      <div className="list">
        {readers.map((r) => {
          const online = r.lastSeenMs !== null && now - r.lastSeenMs < ONLINE_MS;
          return (
            <details className="acc" key={r.id}>
              <summary>
                <span><strong>{r.name}</strong> <span className="muted">· {t(`locations.${r.location}`).replace(/ \(.*\)$/, "")}</span></span>
                <span className="arrow">›</span>
              </summary>
              <div className="acc-body">
                <span className={online ? "ok" : "muted"}>{online ? t("online") : t("offline")}</span>
                <span className="muted">{r.lastSeenMs ? t("lastSeen", { time: when(r.lastSeenMs) }) : t("neverSeen")}{r.lastResult ? ` · ${t(`results.${r.lastResult}`)}` : ""}</span>
                <div className="actions">
                  <button className="btn ghost" aria-busy={busy} disabled={busy} onClick={() => window.confirm(t("confirmRotate")) && run(async () => { const k = await rotateReaderKey({ schoolId, readerId: r.id }); setShown({ name: r.name, key: k.key }); })}>{t("newKey")}</button>
                  <button className="btn ghost danger" aria-busy={busy} disabled={busy} onClick={() => window.confirm(t("confirmDelete", { name: r.name })) && run(async () => { await deleteReader({ schoolId, readerId: r.id }); })}>{t("delete")}</button>
                </div>
              </div>
            </details>
          );
        })}
      </div>
    </main>
  );
}
