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

  async function remove(m: Member) {
    if (!window.confirm(t("confirmRemove", { name: name(m) }))) return;
    await guarded(() => removeMember({ schoolId, uid: m.uid }));
  }

  if (denied) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!members) return null;
  const pending = members.filter((m) => m.status === "pending");
  const active = members.filter((m) => m.status === "active");
  const name = (m: Member) => `${m.firstName} ${m.lastName}`.trim() || m.email;
  const nameOf = (uid: string) => { const m = members.find((x) => x.uid === uid); return m ? name(m) : "?"; };

  return (
    <main className="wide narrow">
      <BackLink href={`/school/${schoolId}`} />
      <h1>{t("title")}</h1>
      {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
      <h2>{t("pending")} ({pending.length})</h2>
      {pending.length === 0 && <p className="muted">{t("nonePending")}</p>}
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
      <h2>{t("active")} ({active.length})</h2>
      <div className="list">
        {active.map((m) => (
          <div className="card" key={m.uid}>
            <div><strong>{name(m)}</strong><div className="muted">{m.email}</div></div>
            {m.uid === user?.uid || m.role === "classroom" || (m.role === "director" && !admin) ? (
              <span className="muted">{m.role ? tr(m.role) : ""}</span>
            ) : (
              <label>{t("role")}
                <select value={m.role} onChange={(e) => change(m.uid, e.target.value)}>
                  {roleList.map((r) => <option key={r} value={r}>{tr(r)}</option>)}
                </select>
              </label>
            )}
            {m.uid !== user?.uid && (m.role !== "director" || admin) && (
              <div className="actions">
                {families.filter((f) => f.guardianIds.includes(m.uid) || f.memberIds.includes(m.uid)).map((f) => (
                  <button key={f.id} className="btn ghost" disabled={busy} onClick={() => guarded(() => removeFamilyMember({ schoolId, familyId: f.id, uid: m.uid }))}>
                    {t("removeFromFamily", { family: nameOf(f.guardianIds[0] ?? "") })}
                  </button>
                ))}
                <button className="btn ghost danger" disabled={busy} onClick={() => remove(m)}>{t("removeFromSchool")}</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </main>
  );
}
