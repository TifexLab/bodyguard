"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import jsQR from "jsqr";

/**
 * Full-screen camera view that reads a parent's QR code (phone or tablet rear camera). Calls `onCode` once with the
 * decoded text and then closes itself through `onClose`. Needs HTTPS and the browser's camera permission.
 */
export function QrCameraScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const t = useTranslations("Gate");
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<"denied" | "none" | null>(null);
  const found = useRef(onCode); // the parent re-renders often; the camera must not restart
  found.current = onCode;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let done = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    const tick = () => {
      const v = video.current;
      if (done || !v || !ctx) return;
      if (v.readyState >= 2 && v.videoWidth > 0) {
        // Downscale: decoding a 640 px wide frame is plenty for a code held close to the camera and keeps the CPU low.
        const scale = Math.min(1, 640 / v.videoWidth);
        canvas.width = Math.round(v.videoWidth * scale);
        canvas.height = Math.round(v.videoHeight * scale);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
        if (hit && hit.data.startsWith("bg1.")) {
          done = true;
          navigator.vibrate?.(80);
          found.current(hit.data);
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) return setError("none");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (done) { stream.getTracks().forEach((tr) => tr.stop()); return; }
        const v = video.current;
        if (!v) return;
        v.srcObject = stream;
        await v.play();
        raf = requestAnimationFrame(tick);
      } catch (err) {
        setError((err as { name?: string }).name === "NotAllowedError" ? "denied" : "none");
      }
    })();

    return () => {
      done = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  return (
    <div className="camscan" role="dialog" aria-modal="true" aria-label={t("cameraTitle")}>
      <div className="camscan-box">
        <video ref={video} playsInline muted />
        <div className="camscan-frame" aria-hidden="true" />
      </div>
      <p className="camscan-hint">{error ? t(error === "denied" ? "cameraDenied" : "cameraNone") : t("cameraTitle")}</p>
      <button className="btn" onClick={onClose}>{t("cameraClose")}</button>
    </div>
  );
}
