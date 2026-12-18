"use client";

import { useTranslations } from "next-intl";
import type { AlertSound } from "./useAlertSound";

/** Compact sound control: "Start duty" (unlocks sound, keeps the screen awake), then one slim line with mute and test buttons. */
export function DutyBar({ sound }: { sound: AlertSound }) {
  const t = useTranslations("Duty");
  if (!sound.armed) {
    return (
      <div className="duty-bar">
        <button className="btn" onClick={sound.arm}>🔔 {t("start")}</button>
        <details className="tip"><summary aria-label={t("startHint")}>i</summary><p className="muted">{t("startHint")}</p></details>
      </div>
    );
  }
  return (
    <div className="duty-bar on">
      <span className={sound.muted ? "muted" : "ok"}>{sound.muted ? t("muted") : t("on")}</span>
      <div className="actions">
        <button className="btn ghost" onClick={() => sound.setMuted(!sound.muted)}>{sound.muted ? t("unmute") : t("mute")}</button>
        <button className="btn ghost" onClick={sound.testBell} aria-label={t("testBell")} title={t("testBell")}>🔔</button>
        <button className="btn ghost" onClick={sound.testSonar} aria-label={t("testSonar")} title={t("testSonar")}>〰️</button>
      </div>
    </div>
  );
}
