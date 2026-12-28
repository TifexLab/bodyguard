"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

/**
 * A button for destructive actions: it fires only after it is held for `ms` (mouse, touch, or Enter/Space on the keyboard).
 * A quick click or tap does nothing. Inside a form it submits the form, so the form's own checks still run.
 */
export function HoldButton({ children, onConfirm, disabled, busy, className = "btn danger", ms = 1200, submit = false }: {
  children: ReactNode;
  onConfirm?: () => void;
  disabled?: boolean;
  busy?: boolean;
  className?: string;
  ms?: number;
  submit?: boolean; // submit the surrounding form when the hold completes
}) {
  const t = useTranslations("Common");
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const el = useRef<HTMLButtonElement>(null);

  const stop = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; setHolding(false); };
  const start = () => {
    if (disabled || busy || timer.current) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      if (submit && el.current?.form) el.current.form.requestSubmit(el.current);
      else onConfirm?.();
    }, ms);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => { if (disabled || busy) stop(); }, [disabled, busy]);

  return (
    <button
      ref={el}
      type={submit ? "submit" : "button"}
      className={`${className} hold${holding ? " holding" : ""}`}
      style={{ ["--hold-ms" as string]: `${ms}ms` }}
      aria-busy={busy}
      disabled={disabled || busy}
      title={t("hold")}
      onClick={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { if (e.button === 0) start(); }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); start(); } }}
      onKeyUp={(e) => { if (e.key === "Enter" || e.key === " ") stop(); }}
      onBlur={stop}
    >
      <span className="hold-text">{children}</span>
      <small className="hold-hint">{t("hold")}</small>
    </button>
  );
}
