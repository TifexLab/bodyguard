"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { collection, onSnapshot, orderBy, query } from "firebase/firestore";
import { db } from "@/firebase/client";
import { addChild } from "@/firebase/api";
import { useMember } from "./useMember";
import { useMyChildren } from "./useMyChildren";
import { FamilyPanel } from "./FamilyPanel";
import { FamilyJoin } from "./FamilyJoin";
import { DeleteChild } from "./DeleteChild";

type Klass = { id: string; name: string };

/** The signed-in member's own children in one school (any role may also be a parent): list, add a child, follow its approval. */
export function MyChildren({ schoolId, schoolName }: { schoolId: string; schoolName?: string }) {
  const t = useTranslations("Children");
  const { user, me, denied } = useMember(schoolId);
  const children = useMyChildren(schoolId, user?.uid, !!me);
  const [classes, setClasses] = useState<Klass[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!me) return;
    return onSnapshot(query(collection(db, "schools", schoolId, "classes"), orderBy("nameLower")), (s) =>
      setClasses(s.docs.map((d) => ({ id: d.id, name: d.get("name") }))));
  }, [me, schoolId]);

  async function onAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;  // a double tap must not add the child twice
    const form = e.currentTarget;
    const f = new FormData(form);
    setError(null);
    setBusy(true);
    try {
      await addChild({ schoolId, firstName: String(f.get("firstName")), lastName: String(f.get("lastName")), classId: String(f.get("classId")) });
      form.reset();
    } catch (err) {
      const c = (err as { code?: string }).code;
      setError(c === "functions/invalid-argument" ? "invalid" : c === "functions/resource-exhausted" ? "limit" : c === "functions/already-exists" ? "duplicate" : "generic");
    } finally {
      setBusy(false);
    }
  }

  if (denied) return <p className="muted">{t("noAccess")}</p>;
  if (!me || !children) return null;
  return (
    <section style={{ display: "grid", gap: 16 }}>
      {schoolName && <h2>{schoolName}</h2>}
      {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
      {children.length === 0 && <p className="muted">{t("emptyParent")}</p>}
      <div className="list">
        {children.map((c) => (
          <div className="card" key={c.id}>
            <div className="actions" style={{ justifyContent: "space-between" }}>
              <strong>{c.firstName} {c.lastName}</strong>
              <span className="muted">{c.className}</span>
            </div>
            <span className="muted">{t(`status.${c.status}`)}</span>
            <DeleteChild schoolId={schoolId} uid={user!.uid} child={c} />
          </div>
        ))}
      </div>
      <details className="join" open={children.length === 0}>
        <summary>{t("addAnother")}</summary>
        <form className="card" onSubmit={onAdd} style={{ marginTop: 12 }}>
          <label>{t("firstName")}<input name="firstName" maxLength={60} required /></label>
          <label>{t("lastName")}<input name="lastName" maxLength={60} required /></label>
          <label>{t("class")}
            <select name="classId" required defaultValue="">
              <option value="" disabled>{t("chooseClass")}</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <button className="btn" aria-busy={busy} disabled={busy}>{t("add")}</button>
          <p className="muted">{t("approvalNote")}</p>
        </form>
      </details>
      {[...new Set(children.filter((c) => c.status === "active" && c.familyId).map((c) => c.familyId as string))].map((fid) => (
        <FamilyPanel key={fid} schoolId={schoolId} familyId={fid} uid={user!.uid} />
      ))}
      <FamilyJoin schoolId={schoolId} uid={user!.uid} />
    </section>
  );
}
