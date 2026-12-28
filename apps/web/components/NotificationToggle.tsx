"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { getMessaging, getToken, isSupported, onMessage } from "firebase/messaging";
import { app, db } from "@/firebase/client";
import { useAuth } from "./AuthProvider";

const VAPID = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
export type NotificationState = "loading" | "unsupported" | "unconfigured" | "blocked" | "off" | "on";

function deviceId() {
  try {
    let id = localStorage.getItem("bg-device");
    if (!id) { id = crypto.randomUUID(); localStorage.setItem("bg-device", id); }
    return id;
  } catch { return "web-default"; }
}

/** Push notification state of THIS device. Each device decides for itself; the token lives in users/{uid}/devices. */
export function useNotifications(enabled = true) {
  const locale = useLocale();
  const { user } = useAuth();
  const [state, setState] = useState<NotificationState>("loading");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | false>(false); // error code of the last failed attempt, shown small so a problem can be traced
  const uid = enabled ? user?.uid : undefined;

  useEffect(() => {
    if (!uid) return;
    (async () => {
      if (!(await isSupported().catch(() => false)) || !("serviceWorker" in navigator)) return setState("unsupported");
      if (!VAPID) return setState("unconfigured");
      if (Notification.permission === "denied") return setState("blocked");
      const snap = await getDoc(doc(db, "users", uid, "devices", deviceId())).catch(() => null);
      setState(snap?.exists() && snap.get("enabled") === true && Notification.permission === "granted" ? "on" : "off");
    })();
  }, [uid]);

  // Show pushes that arrive while the app is open (the service worker handles the background case).
  useEffect(() => {
    if (state !== "on") return;
    const off = onMessage(getMessaging(app), (m) => {
      navigator.serviceWorker.getRegistration("/").then((r) => r?.showNotification(m.data?.title ?? "BodyGuard", { body: m.data?.body, tag: m.data?.tag, data: { link: m.data?.link } }));
    });
    return off;
  }, [state]);

  const turnOn = useCallback(async () => {
    if (!uid) return;
    setBusy(true);
    setFailed(false);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "blocked" : "off"); return; }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const token = await getToken(getMessaging(app), { vapidKey: VAPID, serviceWorkerRegistration: reg });
      await setDoc(doc(db, "users", uid, "devices", deviceId()), { token, enabled: true, locale, platform: "web", updatedAt: serverTimestamp() });
      setState("on");
    } catch (err) {
      console.error("turning notifications on failed", err);
      setFailed((err as { code?: string })?.code || (err as Error)?.name || "error");
    } finally {
      setBusy(false);
    }
  }, [uid, locale]);

  const turnOff = useCallback(async () => {
    if (!uid) return;
    setBusy(true);
    try {
      await deleteDoc(doc(db, "users", uid, "devices", deviceId()));
      setState("off");
    } catch (err) {
      console.error("turning notifications off failed", err);
      setFailed((err as { code?: string })?.code || (err as Error)?.name || "error");
    } finally {
      setBusy(false);
    }
  }, [uid]);

  return { state, busy, failed, turnOn, turnOff };
}

/** True while something about notifications on this device needs the user's attention (shown as a dot on the ⚠ icon). */
export const needsAttention = (s: NotificationState) => s !== "on" && s !== "loading";

/** Body of the notifications popup: state text plus the on/off button. */
export function NotificationPanel({ n }: { n: ReturnType<typeof useNotifications> }) {
  const t = useTranslations("Notifications");
  const { state, busy, failed, turnOn, turnOff } = n;
  if (state === "loading") return <p className="muted">…</p>;
  const text = state === "on" ? "onAny" : state === "off" ? "offAny" : state;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <strong>{t("title")}</strong>
      <p className="muted">{t(text)}</p>
      {(state === "on" || state === "off") && (
        <button className={state === "on" ? "btn ghost" : "btn"} aria-busy={busy} disabled={busy} onClick={state === "on" ? turnOff : turnOn} aria-pressed={state === "on"}>
          {t(state === "on" ? "turnOff" : "turnOn")}
        </button>
      )}
      {failed && <p role="alert" className="err">{t("failed")} <span className="small">({failed})</span></p>}
    </div>
  );
}
