"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** A reminder (sonar ping) sounds this often while requests are still waiting. */
export const REMIND_MS = 30_000;
const MUTE_KEY = "bg.alertMuted";

type Ctx = AudioContext;

/** Church-bell style strike: a few inharmonic partials with different decays, struck twice. Synthesised, no audio files. */
export function playBell(ctx: Ctx) {
  const now = ctx.currentTime;
  for (const offset of [0, 0.9]) {
    [1, 2, 2.76, 5.4, 8.93].forEach((ratio, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const dur = 2.6 / Math.sqrt(i + 1);
      osc.type = "sine";
      osc.frequency.value = 660 * ratio;
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.linearRampToValueAtTime(0.32 / (i + 1), now + offset + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.05);
    });
  }
}

/** Submarine sonar ping with a soft echo. */
function playSonar(ctx: Ctx) {
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const delay = ctx.createDelay(1);
  const feedback = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(1350, now);
  osc.frequency.exponentialRampToValueAtTime(1180, now + 0.35);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.4, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.5);
  delay.delayTime.value = 0.5;
  feedback.gain.value = 0.35;
  osc.connect(gain);
  gain.connect(ctx.destination);
  gain.connect(delay);
  delay.connect(feedback).connect(delay);
  delay.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 1.6);
}

/**
 * Sound alerts for a screen that stays open (class tablet, gate): a bell when a new request appears and a sonar ping
 * every 30 s as a reminder while requests are still waiting. Browsers allow sound only after a tap, so the screen
 * shows a "start duty" button first (`arm`). Also keeps the display awake while on duty.
 */
export function useAlertSound(pendingIds: string[]) {
  const ctxRef = useRef<Ctx | null>(null);
  const [armed, setArmed] = useState(false);
  const [muted, setMutedState] = useState(false);
  const seen = useRef<Set<string>>(new Set());
  const lastSound = useRef(0);
  const pending = useRef<string[]>([]);
  const wake = useRef<{ release: () => Promise<void> } | null>(null);
  const key = pendingIds.join("|");
  pending.current = pendingIds;

  useEffect(() => {
    try {
      setMutedState(localStorage.getItem(MUTE_KEY) === "1");
    } catch {
      /* storage unavailable: stay unmuted */
    }
  }, []);

  const play = useCallback((kind: "bell" | "sonar") => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    void ctx.resume().then(() => (kind === "bell" ? playBell(ctx) : playSonar(ctx))).catch(() => undefined);
    lastSound.current = Date.now();
  }, []);

  const requestWake = useCallback(async () => {
    try {
      const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
      if (nav.wakeLock && !wake.current) wake.current = await nav.wakeLock.request("screen");
    } catch {
      wake.current = null; // not supported or refused: the display may sleep
    }
  }, []);

  const arm = useCallback(() => {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctxRef.current = ctxRef.current ?? new Ctor();
    void ctxRef.current.resume();
    setArmed(true);
    void requestWake();
  }, [requestWake]);

  const setMuted = useCallback((m: boolean) => {
    setMutedState(m);
    try {
      localStorage.setItem(MUTE_KEY, m ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, []);

  // New request: bell once (also for requests already waiting when duty starts).
  useEffect(() => {
    if (!armed) return;
    const fresh = pending.current.filter((id) => !seen.current.has(id));
    seen.current = new Set(pending.current);
    if (fresh.length > 0 && !muted) {
      play("bell");
      navigator.vibrate?.([250, 120, 250]);
    }
  }, [key, armed, muted, play]);

  // Reminder: sonar every 30 s while something is still waiting.
  useEffect(() => {
    if (!armed) return;
    const t = setInterval(() => {
      if (!muted && pending.current.length > 0 && Date.now() - lastSound.current >= REMIND_MS) play("sonar");
    }, 2000);
    return () => clearInterval(t);
  }, [armed, muted, play]);

  // Keep the display awake; the lock is dropped when the tab is hidden, so ask again when it returns.
  useEffect(() => {
    if (!armed) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        wake.current = null;
        void requestWake();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void wake.current?.release().catch(() => undefined);
      wake.current = null;
    };
  }, [armed, requestWake]);

  // Count in the tab title, so a waiting request is visible on other tabs too.
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\)\s*/, "");
    document.title = pendingIds.length > 0 ? `(${pendingIds.length}) ${base}` : base;
    return () => { document.title = base; };
  }, [pendingIds.length]);

  return { armed, muted, arm, setMuted, testBell: () => play("bell"), testSonar: () => play("sonar") };
}

export type AlertSound = ReturnType<typeof useAlertSound>;
