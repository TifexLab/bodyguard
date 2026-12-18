"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/firebase/client";
import { assignChip, removeChip } from "@/firebase/api";
import { useMember } from "@/components/useMember";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";

type Child = { id: string; name: string; className: string; chip: string | null };
const LEADERSHIP = ["director", "deputy", "assistant"];
const errorKey = (e: unknown) => {
  const c = (e as { code?: string })?.code;
  return c === "functions/already-exists" ? "taken" : c === "functions/invalid-argument" ? "invalid" : c === "functions/permission-denied" ? "denied" : "generic";
};

/** Link a chip or card number to a child. A USB keyboard-type reader "types" the number into the focused field. */
export default function ChipsPage() {
  const t = useTranslations("Chips");
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user, me, denied } = useMember(schoolId);
  const [children, setChildren] = useState<Child[] | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const staff = me !== null && (me.admin || LEADERSHIP.includes(me.role));
  const teacher = me !== null && me.role === "teacher";
  const allowed = staff || teacher;
  useEffect(() => {
    if (!user || !me || !allowed) return;
    const col = collection(db, "schools", schoolId, "children");
    const map = (s: { docs: { id: string; get: (f: string) => unknown }[] }) =>
      setChildren(s.docs.map((d) => ({ id: d.id, name: `${d.get("firstName")} ${d.get("lastName")}`.trim(), className: String(d.get("className") ?? ""), chip: (d.get("chip") as string | undefined) ?? null }))
        .sort((a, b) => a.className.localeCompare(b.className) || a.name.localeCompare(b.name)));
    const fail = () => setChildren([]);
    if (staff) return onSnapshot(query(col, where("status", "==", "active")), map, fail);
    if (me.classIds.length === 0) { setChildren([]); return; }
    return onSnapshot(query(col, where("status", "==", "active"), where("classId", "in", me.classIds.slice(0, 30))), map, fail);
  }, [user, me, allowed, staff, schoolId]);

  useEffect(() => { if (active) input.current?.focus(); }, [active]);

  async function onAssign(e: FormEvent<HTMLFormElement>, childId: string) {
    e.preventDefault();
    const form = e.currentTarget;
    const chip = String(new FormData(form).get("chip")).trim();
    setError(null);
    setBusy(true);
    try {
      await assignChip({ schoolId, childId, chip });
      setActive(null);
      form.reset();
    } catch (err) {
      setError(errorKey(err));
      input.current?.select();
    }
    setBusy(false);
  }

  async function onRemove(c: Child) {
    if (!window.confirm(t("confirmRemove", { name: c.name }))) return;
    setError(null);
    setBusy(true);
    try { await removeChip({ schoolId, childId: c.id }); } catch (err) { setError(errorKey(err)); }
    setBusy(false);
  }

  if (denied || (me && !allowed)) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!me || !children) return null;
  const q = filter.trim().toLowerCase();
  const shown = q ? children.filter((c) => `${c.name} ${c.className}`.toLowerCase().includes(q)) : children;

  return (
    <main className="wide narrow">
      <BackLink href={`/school/${schoolId}/administration`} />
      <h1>{t("title")}</h1>
      <p className="muted">{t("hint")}</p>
      {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
      <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t("search")} aria-label={t("search")} />
      {children.length === 0 && <p className="muted">{t("empty")}</p>}
      <div className="list">
        {shown.map((c) => (
          <div className="card" key={c.id}>
            <div className="actions" style={{ justifyContent: "space-between" }}>
              <strong>{c.name} <span className="muted">· {c.className}</span></strong>
              <span className={c.chip ? "ok" : "muted"}>{c.chip ? t("assigned", { chip: c.chip }) : t("none")}</span>
            </div>
            {active === c.id ? (
              <form className="actions" onSubmit={(e) => onAssign(e, c.id)}>
                <input ref={input} name="chip" inputMode="numeric" autoComplete="off" placeholder={t("tapPlaceholder")} aria-label={t("tapPlaceholder")} required />
                <button className="btn" disabled={busy}>{t("save")}</button>
                <button type="button" className="btn ghost" onClick={() => { setActive(null); setError(null); }}>{t("cancel")}</button>
              </form>
            ) : (
              <div className="actions">
                <button className="btn ghost" disabled={busy} onClick={() => { setError(null); setActive(c.id); }}>{c.chip ? t("change") : t("assign")}</button>
                {c.chip && <button className="btn ghost danger" disabled={busy} onClick={() => onRemove(c)}>{t("remove")}</button>}
              </div>
            )}
          </div>
        ))}
      </div>
    </main>
  );
}
