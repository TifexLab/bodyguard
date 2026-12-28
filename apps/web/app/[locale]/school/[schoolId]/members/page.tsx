"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { collection, onSnapshot, orderBy, query } from "firebase/firestore";
import { db } from "@/firebase/client";
import { changeMemberRole, removeFamilyMember, removeMember, reviewMember } from "@/firebase/api";
import { useAuth } from "@/components/AuthProvider";
import { useIsAdmin } from "@/components/useIsAdmin";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";
import { Skeleton } from "@/components/Skeleton";
import { HoldButton } from "@/components/HoldButton";

const fold = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
type Family = { id: string; guardianIds: string[]; memberIds: string[] };
type Member = { uid: string; firstName: string; lastName: string; email: string; status: string; role?: string };
const ROLES = ["parent", "teacher", "assistant", "deputy", "gate"] as const;
// Only the platform admin can make someone a director.
const ADMIN_ROLES = [...ROLES, "director"] as const;

export default function MembersPage() {
  const t = useTranslations("Members");
  const tr = useTranslations("MySchools.roles");
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user } = useAuth();
  const { admin } = useIsAdmin();
  const roleList = admin ? ADMIN_ROLES : ROLES;
  const [members, setMembers] = useState<Member[] | null>(null);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [roles, setRoles] = useState<Record<string, string>>({});
  const [families, setFamilies] = useState<Family[]>([]);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [newRole, setNewRole] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "school" | "family"; uid: string; familyId?: string } | null>(null);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, "schools", schoolId, "members"), orderBy("requestedAt", "desc"));
    return onSnapshot(
      q,
      (s) => setMembers(s.docs.map((d) => ({ uid: d.id, firstName: d.get("firstName") ?? "", lastName: d.get("lastName") ?? "", email: d.get("email") ?? "", status: d.get("status"), role: d.get("role") }))),
      () => setDenied(true),
    );
  }, [user, schoolId]);

  // Leadership reads all families of the school (needed for "remove from family").
  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      collection(db, "schools", schoolId, "families"),
      (s) => setFamilies(s.docs.map((d) => ({ id: d.id, guardianIds: d.get("guardianIds") ?? [], memberIds: d.get("memberIds") ?? [] }))),
      () => setFamilies([]),
    );
  }, [user, schoolId]);

  async function decide(uid: string, decision: "approve" | "reject") {
    setError(null);
    try {
      await reviewMember({ schoolId, uid, decision, role: decision === "approve" ? (roles[uid] ?? "parent") : undefined });
    } catch (err) {
      setError((err as { code?: string }).code === "functions/failed-precondition" ? "oneSchool" : "generic");
    }
  }

  async function change(uid: string, role: string) {
    setError(null);
    try {
      await changeMemberRole({ schoolId, uid, role });
    } catch (err) {
      const c = (err as { code?: string }).code;
      setError(c === "functions/failed-precondition" ? "oneSchool" : c === "functions/permission-denied" ? "notAllowed" : "generic");
    }
  }

  async function guarded(fn: () => Promise<unknown>) {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      const c = (err as { code?: string }).code;
      setError(c === "functions/failed-precondition" ? "lastGuardian" : c === "functions/permission-denied" ? "notAllowed" : "generic");
    }
    setBusy(false);
  }

  // Every removal asks for confirmation inside the page first; nothing runs on the first click.
  async function runConfirmed() {
    if (!confirm) return;
    const c = confirm;
    await guarded(() => (c.kind === "school" ? removeMember({ schoolId, uid: c.uid }) : removeFamilyMember({ schoolId, familyId: c.familyId!, uid: c.uid })));
    setConfirm(null);
    if (c.kind === "school") setSelected(null);
  }

  if (denied) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!members) return <Skeleton />;
  const pending = members.filter((m) => m.status === "pending");
  const active = members.filter((m) => m.status === "active");
  const name = (m: Member) => `${m.firstName} ${m.lastName}`.trim() || m.email;
  const canEdit = (m: Member) => m.uid !== user?.uid && m.role !== "classroom" && (m.role !== "director" || admin);
  const chosen = selected ? active.find((m) => m.uid === selected) ?? null : null;
  const q = fold(search.trim());
  // The whole list (names and roles only); typing narrows it down, a click opens the member's options.
  const suggestions = [...active].sort((x, y) => name(x).localeCompare(name(y))).filter((m) => q === "" || fold(`${m.firstName} ${m.lastName} ${m.lastName} ${m.firstName} ${m.email}`).includes(q));
  const nameOf = (uid: string) => { const m = members.find((x) => x.uid === uid); return m ? name(m) : "?"; };

  return (
    <main className="wide narrow">
      <div className="members-top">
        <BackLink href={`/school/${schoolId}/administration`} />
        <input type="search" value={search} aria-label={t("search")} placeholder={t("searchPlaceholder")} autoComplete="off" onChange={(e) => { setSearch(e.target.value); setSelected(null); setConfirm(null); }} />
      </div>
      {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
      {pending.length > 0 && <h2>{t("pending")} ({pending.length})</h2>}
      <div className="list">
        {pending.map((m) => (
          <div className="card" key={m.uid}>
            <div><strong>{name(m)}</strong><div className="muted">{m.email}</div></div>
            <label>{t("assignRole")}
              <select value={roles[m.uid] ?? "parent"} onChange={(e) => setRoles({ ...roles, [m.uid]: e.target.value })}>
                {roleList.map((r) => <option key={r} value={r}>{tr(r)}</option>)}
              </select>
            </label>
            <div className="actions">
              <button className="btn" onClick={() => decide(m.uid, "approve")}>{t("approve")}</button>
              <button className="btn ghost" onClick={() => decide(m.uid, "reject")}>{t("reject")}</button>
            </div>
          </div>
        ))}
      </div>
      {chosen === null && (
        <ul className="members-list" aria-label={`${t("active")} (${active.length})`}>
          {suggestions.map((m) => (
            <li key={m.uid}>
              <button type="button" onClick={() => { setSelected(m.uid); setNewRole(null); setConfirm(null); }}>
                <strong>{name(m) || t("unnamed")}</strong> <span className="muted">{m.role ? tr(m.role) : ""}</span>
              </button>
            </li>
          ))}
          {suggestions.length === 0 && <li className="muted pad">{t("noMatch")}</li>}
        </ul>
      )}
      {chosen && (
        <div className="card">
          <div className="actions"><div><strong>{name(chosen)}</strong><div className="muted">{chosen.email}</div></div><button className="btn ghost" onClick={() => { setSelected(null); setConfirm(null); setSearch(""); }}>{t("backToList")}</button></div>
          {canEdit(chosen) ? (
            <>
              <div className="actions">
                <label>{t("role")}
                  <select value={newRole ?? chosen.role} onChange={(e) => setNewRole(e.target.value)}>
                    {roleList.map((r) => <option key={r} value={r}>{tr(r)}</option>)}
                  </select>
                </label>
                <button className="btn" aria-busy={busy} disabled={busy || newRole === null || newRole === chosen.role} onClick={() => { void change(chosen.uid, newRole!); setNewRole(null); }}>{t("changeRole")}</button>
              </div>
              <div className="actions">
                {families.filter((f) => f.guardianIds.includes(chosen.uid) || f.memberIds.includes(chosen.uid)).map((f) => (
                  <button key={f.id} className="btn ghost" aria-busy={busy} disabled={busy} onClick={() => setConfirm({ kind: "family", uid: chosen.uid, familyId: f.id })}>
                    {t("removeFromFamily", { family: nameOf(f.guardianIds[0] ?? "") })}
                  </button>
                ))}
                <button className="btn ghost danger" aria-busy={busy} disabled={busy} onClick={() => setConfirm({ kind: "school", uid: chosen.uid })}>{t("removeFromSchool")}</button>
              </div>
              {confirm && confirm.uid === chosen.uid && (
                <div className="confirm" role="alertdialog" aria-live="assertive">
                  <p>{confirm.kind === "school" ? t("confirmRemove", { name: name(chosen) }) : t("confirmRemoveFamily", { name: name(chosen), family: nameOf(families.find((f) => f.id === confirm.familyId)?.guardianIds[0] ?? "") })}</p>
                  <div className="actions">
                    <HoldButton busy={busy} onConfirm={() => void runConfirmed()}>{t("confirmYes")}</HoldButton>
                    <button className="btn ghost" aria-busy={busy} disabled={busy} onClick={() => setConfirm(null)}>{t("confirmNo")}</button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <span className="muted">{chosen.role ? tr(chosen.role) : ""}</span>
          )}
        </div>
      )}
    </main>
  );
}
