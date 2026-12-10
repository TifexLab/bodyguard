"use client";

import { useTranslations } from "next-intl";
import type { AlertSound } from "./useAlertSound";

/** "Start duty" button (unlocks sound and keeps the screen awake), then a small status line with mute and test buttons. */
export function DutyBar({ sound }: { sound: AlertSound }) {
  const t = useTranslations("Duty");
  if (!sound.armed) {
    return (
      <div className="card duty">
        <button className="btn big" onClick={sound.arm}>🔔 {t("start")}</button>
        <p className="muted">{t("startHint")}</p>
      </div>
    );
  }
  return (
    <div className="card duty on">
      <span className={sound.muted ? "muted" : "ok"}>{sound.muted ? t("muted") : t("on")}</span>
      <div className="actions">
        <button className="btn ghost" onClick={() => sound.setMuted(!sound.muted)}>{sound.muted ? t("unmute") : t("mute")}</button>
        <button className="btn ghost" onClick={sound.testBell}>{t("testBell")}</button>
        <button className="btn ghost" onClick={sound.testSonar}>{t("testSonar")}</button>
      </div>
    </div>
  );
}
