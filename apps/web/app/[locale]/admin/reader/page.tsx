"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import jsQR from "jsqr";
import { scanPickup } from "@/firebase/api";
import { useIsAdmin } from "@/components/useIsAdmin";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";

type Entry = { kind: "ok" | "err"; text: string; at: number };

/** Admin test reader: stands in for the external ESP32 device. Scans a parent's QR with the camera or from typed input. */
export default function ReaderPage() {
  const t = useTranslations("Reader");
  const { admin, ready } = useIsAdmin();
  const [on, setOn] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [log, setLog] = useState<Entry[]>([]);
  const video = useRef<HTMLVideoElement>(null);
  const last = useRef<{ code: string; at: number }>({ code: "", at: 0 });

  const submit = useCallback(async (code: string, manual = false) => {
    // The camera sees the same QR many times a second: ignore its repeats for a few seconds (typed input is always sent).
    if (!manual && last.current.code === code && Date.now() - last.current.at < 4000) return;
    last.current = { code, at: Date.now() };
    let entry: Entry;
    try {
      const r = await scanPickup({ code });
      entry = { kind: "ok", text: t("ok", { names: r.children.join(", "), classes: r.classes.join(", ") }), at: Date.now() };
    } catch (err) {
      const c = (err as { code?: string }).code;
      entry = { kind: "err", at: Date.now(), text: t(c === "functions/deadline-exceeded" ? "expired" : c === "functions/failed-precondition" ? "used" : c === "functions/permission-denied" ? "denied" : "unknown") };
    }
    setLog((l) => [entry, ...l].slice(0, 12));
  }, [t]);

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    const canvas = document.createElement("canvas");
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        timer = setInterval(() => {
          if (!v.videoWidth) return;
          canvas.width = v.videoWidth;
          canvas.height = v.videoHeight;
          ctx.drawImage(v, 0, 0);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const found = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
          if (found?.data) void submit(found.data);
        }, 250);
      } catch {
        setCameraError(true);
        setOn(false);
      }
    })();
    return () => { if (timer) clearInterval(timer); stream?.getTracks().forEach((s) => s.stop()); };
  }, [on, submit]);

  async function onManual(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const code = String(new FormData(form).get("code")).trim();
    form.reset();
    if (code) await submit(code, true);
  }

  if (!ready) return null;
  if (!admin) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  return (
    <main className="wide narrow">
      <BackLink href="/" />
      <h1>{t("title")}</h1>
      <p className="muted">{t("hint")}</p>
      <div className="card">
        {on && <video ref={video} playsInline muted style={{ width: "100%", maxHeight: 360, borderRadius: 12, background: "#000" }} />}
        {cameraError && <p role="alert" className="err">{t("cameraError")}</p>}
        <button className="btn" onClick={() => { setCameraError(false); setOn(!on); }}>{on ? t("stop") : t("start")}</button>
        <form onSubmit={onManual} className="actions">
          <input name="code" autoComplete="off" placeholder={t("manual")} aria-label={t("manual")} style={{ flex: 1 }} />
          <button className="btn ghost">{t("send")}</button>
        </form>
      </div>
      <h2>{t("history")}</h2>
      {log.length === 0 && <p className="muted">{t("empty")}</p>}
      <div className="list">
        {log.map((e) => (
          <div className="card" key={e.at + e.text}>
            <span className={e.kind === "ok" ? "ok" : "err"}>{e.text}</span>
            <span className="muted">{time(e.at)}</span>
          </div>
        ))}
      </div>
    </main>
  );
}
