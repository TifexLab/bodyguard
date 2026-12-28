"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/firebase/client";
import { updatePickupSettings } from "@/firebase/api";
import { useMember } from "@/components/useMember";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";
import { Skeleton } from "@/components/Skeleton";

type Mode = "off" | "gate" | "qr";
const LEADERSHIP = ["director", "deputy", "assistant"];
const MINUTES = [15, 30, 45, 60];

/** Leadership decides whether parents may prepare a pickup in advance, and with one step or two. */
export default function PickupSettingsPage() {
  const t = useTranslations("PickupSettings");
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user, me, denied } = useMember(schoolId);
  const [mode, setMode] = useState<Mode>("off");
  const [minutes, setMinutes] = useState(30);
  const [presence, setPresence] = useState(false);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [fromOn, setFromOn] = useState(false);
  const [fromTime, setFromTime] = useState("14:30");
  const [loaded, setLoaded] = useState(false);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const allowed = me !== null && (me.admin || LEADERSHIP.includes(me.role));
  useEffect(() => {
    if (!user || !allowed) return;
    getDoc(doc(db, "schools", schoolId)).then((s) => {
      const m = s.get("settings.advancePickup");
      setMode(m === "gate" || m === "qr" ? m : "off");
      setMinutes(Number(s.get("settings.advanceMinutes")) || 30);
      setPresence(s.get("settings.presenceTracking") === true);
      setFromOn(s.get("settings.pickupFromEnabled") === true);
      const ft = s.get("settings.pickupFromTime");
      if (typeof ft === "string" && /^\d\d:\d\d$/.test(ft)) setFromTime(ft);
      setLoaded(true);
    }, () => setLoaded(true));
  }, [user, allowed, schoolId]);

  async function save(next: Mode, mins: number) {
    setState("saving");
    try {
      await updatePickupSettings({ schoolId, advancePickup: next, advanceMinutes: mins });
      setState("saved");
    } catch {
      setState("error");
    }
  }
  const pick = (m: Mode) => { setMode(m); void save(m, minutes); };
  const togglePresence = async (on: boolean) => {
    setPresence(on);
    setState("saving");
    try { await updatePickupSettings({ schoolId, advancePickup: mode, advanceMinutes: minutes, presenceTracking: on }); setState("saved"); } catch { setPresence(!on); setState("error"); }
  };
  const saveFrom = async (on: boolean, time: string) => {
    const prev = { on: fromOn, time: fromTime };
    setFromOn(on); setFromTime(time);
    if (!/^\d\d:\d\d$/.test(time)) return;
    setState("saving");
    try { await updatePickupSettings({ schoolId, advancePickup: mode, advanceMinutes: minutes, pickupFromEnabled: on, pickupFromTime: time }); setState("saved"); } catch { setFromOn(prev.on); setFromTime(prev.time); setState("error"); }
  };
  const pickMinutes = (n: number) => { setMinutes(n); void save(mode, n); };

  if (denied || (me && !allowed)) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!me || !loaded) return <Skeleton />;
  const modeToggle = (id: Mode) => ({ on: mode === id, set: (on: boolean) => pick(on ? id : "off"), disabled: id === "off" && mode === "off" });
  const rows: { id: string; label: string; hint: string; toggle?: { on: boolean; set: (on: boolean) => void; disabled?: boolean }; extra?: ReactNode }[] = [
    { id: "off", label: t("off"), hint: t("offHint"), toggle: modeToggle("off") },
    { id: "gate", label: t("gate"), hint: t("gateHint"), toggle: modeToggle("gate") },
    { id: "qr", label: t("qr"), hint: t("qrHint"), toggle: modeToggle("qr") },
    { id: "presence", label: t("presence"), hint: t("presenceHint"), toggle: { on: presence, set: (on) => void togglePresence(on) } },
    { id: "minutes", label: t("minutes"), hint: t("minutesHint"), extra: (
      <select aria-label={t("minutes")} disabled={mode === "off"} value={minutes} onChange={(e) => pickMinutes(Number(e.target.value))}>
        {MINUTES.map((n) => <option key={n} value={n}>{t("minutesValue", { n })}</option>)}
      </select>
    ) },
    { id: "from", label: t("from"), hint: t("fromHint"), toggle: { on: fromOn, set: (on) => void saveFrom(on, fromTime) }, extra: fromOn ? (
      <input type="time" aria-label={t("fromTime")} value={fromTime} onChange={(e) => void saveFrom(true, e.target.value)} />
    ) : null },
  ];
  return (
    <main className="wide narrow">
      <BackLink href={`/school/${schoolId}/administration`} />
      <h1>{t("title")}</h1>
      <p className="muted">{t("intro")}</p>
      <div className="settings-list">
        {rows.map((r) => (
          <div className="setting" key={r.id}>
            <div className="setting-row">
              <button type="button" className="setting-name" aria-expanded={openRow === r.id} onClick={() => setOpenRow(openRow === r.id ? null : r.id)}>
                {r.label}<span className="arrow" aria-hidden="true">›</span>
              </button>
              <span className="setting-ctl">
                {r.extra}
                {r.toggle && (
                  <button type="button" role="switch" aria-checked={r.toggle.on} aria-label={r.label} className={`sw${r.toggle.on ? " on" : ""}`} disabled={r.toggle.disabled} onClick={() => r.toggle!.set(!r.toggle!.on)}><span /></button>
                )}
              </span>
            </div>
            {openRow === r.id && <p className="muted setting-hint">{r.hint}</p>}
          </div>
        ))}
      </div>
      {state === "saved" && <p role="status" className="ok">{t("saved")}</p>}
      {state === "error" && <p role="alert" className="err">{t("error")}</p>}
    </main>
  );
}
