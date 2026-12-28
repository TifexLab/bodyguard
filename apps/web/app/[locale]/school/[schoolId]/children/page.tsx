"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/firebase/client";
import { reviewChild } from "@/firebase/api";
import { useMember } from "@/components/useMember";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";
import { FamilyReview } from "@/components/FamilyReview";
import { Skeleton } from "@/components/Skeleton";

type Child = { id: string; firstName: string; lastName: string; className: string; addedBy: string };
const STAFF_ADMIN = ["director", "deputy", "assistant"];

/** Pending children waiting for approval: leadership sees all, a teacher only the children of their classes. */
export default function ChildrenReviewPage() {
  const t = useTranslations("Children");
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user, me, denied: noMember } = useMember(schoolId);
  const [children, setChildren] = useState<Child[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  const isStaff = me !== null && STAFF_ADMIN.includes(me.role);
  const isTeacher = me?.role === "teacher";

  useEffect(() => {
    if (!user || !me) return;
    const col = collection(db, "schools", schoolId, "children");
    const map = (s: { docs: { id: string; get: (f: string) => unknown }[] }) =>
      setChildren(s.docs.map((d) => ({ id: d.id, firstName: String(d.get("firstName")), lastName: String(d.get("lastName")), className: String(d.get("className") ?? ""), addedBy: String(d.get("addedBy")) })));
    const fail = () => setDenied(true);
    if (isStaff) return onSnapshot(query(col, where("status", "==", "pending")), map, fail);
    if (isTeacher && me.classIds.length > 0) {
      // Firestore "in" takes at most 30 values.
      return onSnapshot(query(col, where("status", "==", "pending"), where("classId", "in", me.classIds.slice(0, 30))), map, fail);
    }
    setChildren([]);
  }, [user, me, schoolId, isStaff, isTeacher]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError((err as { code?: string }).code === "functions/permission-denied" ? "own" : "generic");
    }
  }

  if (denied || noMember || (me && !isStaff && !isTeacher)) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!me || !children) return <Skeleton />;

  return (
    <main className="wide narrow">
      <div className="members-top">
        <BackLink href={`/school/${schoolId}/administration`} />
        <h1 className="inline">{t("titleReview")}</h1>
      </div>
      {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
      <h2>{t("pendingChildren")} ({children.length})</h2>
      {children.length === 0 && <p className="muted">{t("emptyReview")}</p>}
      <div className="list">
        {children.map((c) => (
          <details className="acc" key={c.id}>
            <summary>
              <span><strong>{c.firstName} {c.lastName}</strong> <span className="muted">· {c.className}</span></span>
              <span className="arrow">›</span>
            </summary>
            <div className="acc-body">
              {c.addedBy === user?.uid ? (
                <span className="muted">{t("ownChild")}</span>
              ) : (
                <div className="actions">
                  <button className="btn" onClick={() => run(() => reviewChild({ schoolId, childId: c.id, decision: "approve" }))}>{t("approve")}</button>
                  <button className="btn ghost" onClick={() => run(() => reviewChild({ schoolId, childId: c.id, decision: "reject" }))}>{t("reject")}</button>
                </div>
              )}
            </div>
          </details>
        ))}
      </div>
      {user && (isStaff || isTeacher) && <FamilyReview schoolId={schoolId} uid={user.uid} leadership={isStaff} />}
    </main>
  );
}
