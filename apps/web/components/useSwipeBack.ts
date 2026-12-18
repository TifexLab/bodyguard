"use client";

import { useEffect } from "react";
import { useRouter } from "@/i18n/navigation";

/** Swipe right anywhere on the screen to go one level up (replaces the "Back" link on small screens). */
export function useSwipeBack(href: string, enabled = true) {
  const router = useRouter();
  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number; t: number } | null = null;
    const down = (e: TouchEvent) => { const p = e.touches[0]; start = e.touches.length === 1 ? { x: p.clientX, y: p.clientY, t: Date.now() } : null; };
    const up = (e: TouchEvent) => {
      if (!start) return;
      const p = e.changedTouches[0];
      const dx = p.clientX - start.x, dy = Math.abs(p.clientY - start.y), dt = Date.now() - start.t;
      start = null;
      if (dx > 90 && dx > dy * 2 && dt < 700) router.push(href);
    };
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchend", up, { passive: true });
    return () => { window.removeEventListener("touchstart", down); window.removeEventListener("touchend", up); };
  }, [href, enabled, router]);
}
