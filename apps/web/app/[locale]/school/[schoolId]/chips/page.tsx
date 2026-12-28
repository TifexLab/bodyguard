"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/firebase/client";
import { assignChip, removeChip } from "@/firebase/api";
import { useMember } from "@/components/useMember";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";
import { Skeleton } from "@/components/Skeleton";

type Child = { id: string; name: string; className: string; chip: string | null };
const LEADERSHIP = ["director", "deputy", "assistant"];
const fold = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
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
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");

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

  async function onAssign(e: FormEvent<HTMLFormElement>, childId: string) {
    e.preventDefault();
    const form = e.currentTarget;
    const chip = String(new FormData(form).get("chip")).trim();
    setError(null);
    setBusy(true);
    try {
      await assignChip({ schoolId, childId, chip });
      form.reset();
      const box = form.closest("details");
      if (box) box.open = false;
    } catch (err) {
      setError(errorKey(err));
      form.querySelector("input")?.select();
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
  if (!me || !children) return <Skeleton />;
  // "Contains" search over the child's name and class, without regard to case or diacritics.
  const q = fold(filter.trim());
  const shown = q ? children.filter((c) => fold(`${c.name} ${c.className}`).includes(q)) : children;

  return (
    <main className="wide narrow">
      <div className="members-top">
        <BackLink href={`/school/${schoolId}/administration`} />
        <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t("search")} aria-label={t("search")} autoComplete="off" />
      </div>
      <details className="tip"><summary aria-label={t("info")}>i</summary><p className="muted">{t("hint")}</p></details>
      {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
      {children.length === 0 && <p className="muted">{t("empty")}</p>}
      {children.length > 0 && shown.length === 0 && <p className="muted">{t("noMatch")}</p>}
      <div className="list">
        {shown.map((c) => (
          <details className="acc" key={c.id} onToggle={(e) => { if (e.currentTarget.open) e.currentTarget.querySelector("input")?.focus(); else setError(null); }}>
            <summary>
              <span><strong>{c.name}</strong> <span className="muted">· {c.className}</span></span>
              <span className="chipstate"><span className={c.chip ? "ok" : "muted"}>{c.chip ? t("assigned", { chip: c.chip }) : t("none")}</span><span className="arrow">›</span></span>
            </summary>
            <form className="acc-body" onSubmit={(e) => onAssign(e, c.id)}>
              <input name="chip" inputMode="numeric" autoComplete="off" placeholder={t("tapPlaceholder")} aria-label={t("tapPlaceholder")} required />
              <div className="actions">
                <button className="btn" aria-busy={busy} disabled={busy}>{c.chip ? t("change") : t("assign")}</button>
                {c.chip && <button type="button" className="btn ghost danger" aria-busy={busy} disabled={busy} onClick={() => onRemove(c)}>{t("remove")}</button>}
              </div>
            </form>
          </details>
        ))}
      </div>
    </main>
  );
}
