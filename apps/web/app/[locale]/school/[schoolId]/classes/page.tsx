"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { collection, doc, getDoc, onSnapshot, orderBy, query } from "firebase/firestore";
import { db } from "@/firebase/client";
import { assignTeacher, createClass, renameClass } from "@/firebase/api";
import { useAuth } from "@/components/AuthProvider";
import { useIsAdmin } from "@/components/useIsAdmin";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";
import { ClassDevices } from "@/components/ClassDevices";
import { Skeleton } from "@/components/Skeleton";

type Klass = { id: string; name: string; teachers: Record<string, string> };
type Person = { uid: string; name: string };
const STAFF_ADMIN = ["director", "deputy", "assistant"];

export default function ClassesPage() {
  const t = useTranslations("Classes");
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user } = useAuth();
  const { admin } = useIsAdmin();
  const [classes, setClasses] = useState<Klass[] | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    if (!user) return;
    getDoc(doc(db, "schools", schoolId, "members", user.uid)).then((m) => setRole(m.get("role") ?? null), () => setDenied(true));
    const q = query(collection(db, "schools", schoolId, "classes"), orderBy("nameLower"));
    return onSnapshot(q, (s) => setClasses(s.docs.map((d) => ({ id: d.id, name: d.get("name"), teachers: d.get("teachers") ?? {} }))), () => setDenied(true));
  }, [user, schoolId]);

  const manage = admin || (role !== null && STAFF_ADMIN.includes(role));

  // Teachers and assistants of the school, for the "add teacher" selects (only managers may read members).
  useEffect(() => {
    if (!manage) return;
    return onSnapshot(collection(db, "schools", schoolId, "members"), (s) =>
      setPeople(
        s.docs
          .filter((d) => d.get("status") === "active" && ["teacher", "assistant"].includes(d.get("role")))
          .map((d) => ({ uid: d.id, name: `${d.get("firstName") ?? ""} ${d.get("lastName") ?? ""}`.trim() || d.get("email") })),
      ),
    );
  }, [manage, schoolId]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (err) {
      const c = (err as { code?: string }).code;
      setError(c === "functions/already-exists" ? "exists" : c === "functions/invalid-argument" ? "invalid" : "generic");
    }
  }

  async function onCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    await run(() => createClass({ schoolId, name: String(new FormData(form).get("name")) }));
    form.reset();
  }

  const allowed = admin || (role !== null && [...STAFF_ADMIN, "teacher"].includes(role));
  if (denied || (role !== null && !allowed)) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!classes || !user) return <Skeleton />;

  return (
    <main className="wide narrow">
      <BackLink href={`/school/${schoolId}/administration`} />
      <h1>{t("title")}</h1>
      {!manage && <p className="muted">{t("readOnly")}</p>}
      {error && <p role="alert" className="err">{t(`errors.${error}`)}</p>}
      {manage && (
        <form className="card" onSubmit={onCreate}>
          <label>{t("name")}<input name="name" maxLength={40} placeholder={t("namePlaceholder")} required /></label>
          <button className="btn">{t("create")}</button>
        </form>
      )}
      {classes.length === 0 && <p className="muted">{t("empty")}</p>}
      <div className="list">
        {classes.map((c) => {
          const mine = user.uid in c.teachers;
          const free = people.filter((p) => !(p.uid in c.teachers));
          return (
            <details className="acc" key={c.id} style={mine ? { borderColor: "var(--accent)" } : undefined}>
              <summary>
                <span>
                  <strong>{c.name}</strong>{mine && <> <span className="muted">· {t("mine")}</span></>}
                  <br /><span className="muted">{Object.values(c.teachers).join(", ") || t("noTeachers")}</span>
                </span>
                <span className="arrow">›</span>
              </summary>
              <div className="acc-body">
                <div className="actions">
                  {Object.entries(c.teachers).map(([uid, name]) => (
                    <span key={uid} className="chip">
                      {name}
                      {manage && <button aria-label={t("remove", { name })} onClick={() => run(() => assignTeacher({ schoolId, classId: c.id, uid, assigned: false }))}>×</button>}
                    </span>
                  ))}
                  {Object.keys(c.teachers).length === 0 && <span className="muted">{t("noTeachers")}</span>}
                </div>
                {manage && (
                  <div className="actions">
                    <select aria-label={t("addTeacher")} value="" onChange={(e) => e.target.value && run(() => assignTeacher({ schoolId, classId: c.id, uid: e.target.value, assigned: true }))}>
                      <option value="">{t("addTeacher")}</option>
                      {free.map((p) => <option key={p.uid} value={p.uid}>{p.name}</option>)}
                    </select>
                    <button className="btn ghost" onClick={() => {
                      const name = window.prompt(t("renamePrompt"), c.name);
                      if (name) run(() => renameClass({ schoolId, classId: c.id, name }));
                    }}>{t("rename")}</button>
                  </div>
                )}
              </div>
            </details>
          );
        })}
      </div>
      {manage && classes.length > 0 && <ClassDevices schoolId={schoolId} classes={classes.map((c) => ({ id: c.id, name: c.name }))} />}
    </main>
  );
}
