"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { collection, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db } from "@/firebase/client";
import { addChild } from "@/firebase/api";
import { useMember } from "@/components/useMember";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";

type Child = { id: string; firstName: string; lastName: string; className: string; status: string };
type Klass = { id: string; name: string };

/** The signed-in member's own children (any role may also be a parent): add a child, follow its approval. */
export default function MyChildrenPage() {
  const t = useTranslations("Children");
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user, me, denied } = useMember(schoolId);
  const [children, setChildren] = useState<Child[] | null>(null);
  const [classes, setClasses] = useState<Klass[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !me) return;
    const q = query(collection(db, "schools", schoolId, "children"), where("addedBy", "==", user.uid));
    return onSnapshot(q, (s) =>
      setChildren(s.docs.map((d) => ({ id: d.id, firstName: d.get("firstName"), lastName: d.get("lastName"), className: d.get("className") ?? "", status: d.get("status") }))), () => setChildren([]));
  }, [user, me, schoolId]);

  useEffect(() => {
    if (!me) return;
    return onSnapshot(query(collection(db, "schools", schoolId, "classes"), orderBy("nameLower")), (s) =>
      setClasses(s.docs.map((d) => ({ id: d.id, name: d.get("name") }))));
  }, [me, schoolId]);

  async function onAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setError(null);
    try {
      await addChild({ schoolId, firstName: String(f.get("firstName")), lastName: String(f.get("lastName")), classId: String(f.get("classId")) });
      form.reset();
    } catch (err) {
      const c = (err as { code?: string }).code;
      setError(c === "functions/invalid-argument" ? "invalid" : c === "functions/resource-exhausted" ? "limit" : "generic");
    }
  }

  if (denied) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!me || !children) return null;
  return (
    <main className="wide">
      <BackLink href={`/school/${schoolId}`} />
      <h1>{t("titleParent")}</h1>
      {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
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
      {children.length === 0 && <p className="muted">{t("emptyParent")}</p>}
      <div className="list">
        {children.map((c) => (
          <div className="card" key={c.id}>
            <div className="actions" style={{ justifyContent: "space-between" }}>
              <strong>{c.firstName} {c.lastName}</strong>
              <span className="muted">{c.className}</span>
            </div>
            <span className="muted">{t(`status.${c.status}`)}</span>
          </div>
        ))}
      </div>
    </main>
  );
}
