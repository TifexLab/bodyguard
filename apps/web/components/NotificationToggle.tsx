"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { getMessaging, getToken, isSupported, onMessage } from "firebase/messaging";
import { app, db } from "@/firebase/client";
import { useAuth } from "./AuthProvider";

const VAPID = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
type State = "loading" | "unsupported" | "unconfigured" | "blocked" | "off" | "on";

function deviceId() {
  try {
    let id = localStorage.getItem("bg-device");
    if (!id) { id = crypto.randomUUID(); localStorage.setItem("bg-device", id); }
    return id;
  } catch { return "web-default"; }
}

/** Switch for pickup notifications on THIS device. Each device decides for itself; the token lives in users/{uid}/devices. */
export function NotificationToggle({ parent = false }: { parent?: boolean }) {
  const t = useTranslations("Notifications");
  const locale = useLocale();
  const { user } = useAuth();
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!user) return;
    (async () => {
      if (!(await isSupported().catch(() => false)) || !("serviceWorker" in navigator)) return setState("unsupported");
      if (!VAPID) return setState("unconfigured");
      if (Notification.permission === "denied") return setState("blocked");
      const snap = await getDoc(doc(db, "users", user.uid, "devices", deviceId())).catch(() => null);
      setState(snap?.exists() && snap.get("enabled") === true && Notification.permission === "granted" ? "on" : "off");
    })();
  }, [user]);

  // Show pushes that arrive while the app is open (the service worker handles the background case).
  useEffect(() => {
    if (state !== "on") return;
    const off = onMessage(getMessaging(app), (m) => {
      navigator.serviceWorker.getRegistration("/").then((r) => r?.showNotification(m.data?.title ?? "BodyGuard", { body: m.data?.body, tag: m.data?.tag, data: { link: m.data?.link } }));
    });
    return off;
  }, [state]);

  const turnOn = useCallback(async () => {
    if (!user) return;
    setBusy(true);
    setFailed(false);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "blocked" : "off"); return; }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const token = await getToken(getMessaging(app), { vapidKey: VAPID, serviceWorkerRegistration: reg });
      await setDoc(doc(db, "users", user.uid, "devices", deviceId()), { token, enabled: true, locale, platform: "web", updatedAt: serverTimestamp() });
      setState("on");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }, [user, locale]);

  const turnOff = useCallback(async () => {
    if (!user) return;
    setBusy(true);
    try {
      await deleteDoc(doc(db, "users", user.uid, "devices", deviceId()));
      setState("off");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }, [user]);

  if (state === "loading") return null;
  return (
    <div className="card">
      <div className="actions" style={{ justifyContent: "space-between" }}>
        <div>
          <strong>{t("title")}</strong>
          <div className="muted">{t(state === "on" ? (parent ? "onParent" : "on") : state === "off" && parent ? "offParent" : state === "unsupported" ? "unsupported" : state === "unconfigured" ? "unconfigured" : state === "blocked" ? "blocked" : "off")}</div>
        </div>
        {(state === "on" || state === "off") && (
          <button className={state === "on" ? "btn ghost" : "btn"} disabled={busy} onClick={state === "on" ? turnOff : turnOn} aria-pressed={state === "on"}>
            {t(state === "on" ? "turnOff" : "turnOn")}
          </button>
        )}
      </div>
      {failed && <p role="alert" className="err">{t("failed")}</p>}
    </div>
  );
}
