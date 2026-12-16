"use client";

import { useEffect, useRef } from "react";
import { playBell } from "./useAlertSound";

type R = { id: string; status: string; by: string };

/**
 * Parent side: rings the bell when one of MY requests changes to "handed_over" (the child passed the gate) while the
 * page is open. Browsers allow sound only after a tap, so the audio context is unlocked by the first tap anywhere
 * (the parent taps "Pick up" to request the child anyway). Requests that are already handed over on load stay silent.
 */
export function useHandoverBell(reqs: R[], uid: string | undefined) {
  const ctx = useRef<AudioContext | null>(null);
  const prev = useRef<Map<string, string> | null>(null);

  useEffect(() => {
    const unlock = () => {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      ctx.current = ctx.current ?? new Ctor();
      void ctx.current.resume();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  useEffect(() => {
    const now = new Map(reqs.filter((r) => r.by === uid).map((r) => [r.id, r.status]));
    const before = prev.current;
    prev.current = now;
    if (!before) return;
    const out = [...now].some(([id, st]) => st === "handed_over" && before.has(id) && before.get(id) !== "handed_over");
    if (!out) return;
    const c = ctx.current;
    if (c) void c.resume().then(() => playBell(c)).catch(() => undefined);
    navigator.vibrate?.([250, 120, 250]);
  }, [reqs, uid]);
}
