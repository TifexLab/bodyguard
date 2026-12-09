"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { collection, doc, getDoc, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db } from "@/firebase/client";
import { addChild, reviewChild } from "@/firebase/api";
import { useAuth } from "@/components/AuthProvider";
import { useIsAdmin } from "@/components/useIsAdmin";
import { Link } from "@/i18n/navigation";

type Child = { id: string; firstName: string; lastName: string; className: string; status: string };
type Klass = { id: string; name: string };
type Me = { role: string; classIds: string[] };
const STAFF_ADMIN = ["director", "deputy", "assistant"];

export default function ChildrenPage() {
  const t = useTranslations("Children");
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user } = useAuth();
  const { admin, ready } = useIsAdmin();
  const [me, setMe] = useState<Me | null>(null);
  const [children, setChildren] = useState<Child[] | null>(null);
  const [classes, setClasses] = useState<Klass[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    if (!user || !ready) return;
    if (admin) return setMe({ role: "director", classIds: [] }); // the platform admin acts with leadership rights
    getDoc(doc(db, "schools", schoolId, "members", user.uid)).then(
      (m) => (m.get("status") === "active" ? setMe({ role: m.get("role"), classIds: m.get("classIds") ?? [] }) : setDenied(true)),
      () => setDenied(true),
    );
  }, [user, ready, admin, schoolId]);

  const isParent = me?.role === "parent";
  const isStaff = me !== null && STAFF_ADMIN.includes(me.role);
  const isTeacher = me !== null && ["teacher", "assistant"].includes(me.role);

  useEffect(() => {
    if (!user || !me) return;
    const col = collection(db, "schools", schoolId, "children");
    const map = (s: { docs: { id: string; get: (f: string) => unknown }[] }) =>
      setChildren(s.docs.map((d) => ({ id: d.id, firstName: String(d.get("firstName")), lastName: String(d.get("lastName")), className: String(d.get("className") ?? ""), status: String(d.get("status")) })));
    const fail = () => setDenied(true);
    if (isParent) return onSnapshot(query(col, where("addedBy", "==", user.uid)), map, fail);
    if (isStaff) return onSnapshot(query(col, where("status", "==", "pending")), map, fail);
    if (isTeacher && me.classIds.length > 0) {
      // Firestore "in" takes at most 30 values.
      return onSnapshot(query(col, where("status", "==", "pending"), where("classId", "in", me.classIds.slice(0, 30))), map, fail);
    }
    setChildren([]);
  }, [user, me, schoolId, isParent, isStaff, isTeacher]);

  useEffect(() => {
    if (!isParent) return;
    return onSnapshot(query(collection(db, "schools", schoolId, "classes"), orderBy("nameLower")), (s) =>
      setClasses(s.docs.map((d) => ({ id: d.id, name: d.get("name") }))));
  }, [isParent, schoolId]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (err) {
      const c = (err as { code?: string }).code;
      setError(c === "functions/invalid-argument" ? "invalid" : c === "functions/resource-exhausted" ? "limit" : "generic");
    }
  }

  async function onAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    await run(() => addChild({ schoolId, firstName: String(f.get("firstName")), lastName: String(f.get("lastName")), classId: String(f.get("classId")) }));
    form.reset();
  }

  if (denied) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!me || !children) return null;

  return (
    <main className="wide">
      <p><Link href={`/school/${schoolId}`}>{t("back")}</Link></p>
      <h1>{isParent ? t("titleParent") : t("titleReview")}</h1>
      {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
      {isParent && (
        <form className="card" onSubmit={onAdd}>
          <label>{t("firstName")}<input name="firstName" maxLength={60} required /></label>
          <label>{t("lastName")}<input name="lastName" maxLength={60} required /></label>
          <label>{t("class")}
            <select name="classId" required defaultValue="">
              <option value="" disabled>{t("chooseClass")}</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <button className="btn">{t("add")}</button>
          <p className="muted">{t("approvalNote")}</p>
        </form>
      )}
      {children.length === 0 && <p className="muted">{isParent ? t("emptyParent") : t("emptyReview")}</p>}
      <div className="list">
        {children.map((c) => (
          <div className="card" key={c.id}>
            <div className="actions" style={{ justifyContent: "space-between" }}>
              <strong>{c.firstName} {c.lastName}</strong>
              <span className="muted">{c.className}</span>
            </div>
            {isParent ? (
              <span className="muted">{t(`status.${c.status}`)}</span>
            ) : (
              <div className="actions">
                <button className="btn" onClick={() => run(() => reviewChild({ schoolId, childId: c.id, decision: "approve" }))}>{t("approve")}</button>
                <button className="btn ghost" onClick={() => run(() => reviewChild({ schoolId, childId: c.id, decision: "reject" }))}>{t("reject")}</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </main>
  );
}
