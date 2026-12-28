"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/firebase/client";
import { createClassDevice, removeMember, resetClassDevicePassword, setClassDeviceClasses } from "@/firebase/api";

type Device = { uid: string; name: string; email: string; classIds: string[] };
type Cred = { name: string; email: string; password: string };

function ClassPicker({ classes, value, onChange }: { classes: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="actions">
      {classes.map((c) => (
        <label className="check" key={c.id}>
          <input type="checkbox" checked={value.includes(c.id)} onChange={(e) => onChange(e.target.checked ? [...value, c.id] : value.filter((x) => x !== c.id))} /> {c.name}
        </label>
      ))}
    </div>
  );
}

/**
 * Class devices for leadership: a shared account for a tablet in the classroom (one or more classes).
 * The login e-mail and password are shown once after creating the device or resetting its password.
 */
export function ClassDevices({ schoolId, classes }: { schoolId: string; classes: { id: string; name: string }[] }) {
  const t = useTranslations("Devices");
  const [devices, setDevices] = useState<Device[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<{ uid: string; ids: string[] } | null>(null);
  const [cred, setCred] = useState<Cred | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const nameOf = (id: string) => classes.find((c) => c.id === id)?.name ?? "?";

  useEffect(() => {
    return onSnapshot(collection(db, "schools", schoolId, "members"), (s) =>
      setDevices(
        s.docs.filter((d) => d.get("role") === "classroom").map((d) => ({ uid: d.id, name: d.get("firstName") ?? "", email: d.get("email") ?? "", classIds: d.get("classIds") ?? [] })).sort((a, b) => a.name.localeCompare(b.name)),
      ),
    );
  }, [schoolId]);

  async function run(fn: () => Promise<void>) {
    setError(false);
    setBusy(true);
    try {
      await fn();
    } catch {
      setError(true);
    }
    setBusy(false);
  }

  function onCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const name = String(new FormData(form).get("name")).trim();
    if (!name || selected.length === 0) return setError(true);
    return run(async () => {
      const r = await createClassDevice({ schoolId, name, classIds: selected });
      setCred({ name, email: r.email, password: r.password });
      setSelected([]);
      form.reset();
    });
  }

  return (
    <details className="acc">
      <summary>
        <span><strong>{t("title")}</strong><br /><span className="muted">{t("hint")}</span></span>
        <span className="arrow">›</span>
      </summary>
      <div className="acc-body">
      {error && <p role="alert" className="err">{t("error")}</p>}
      {cred && (
        <div className="card cred" role="status">
          <strong>{t("credentials", { name: cred.name })}</strong>
          <span className="muted">{t("credentialsHint")}</span>
          <span>{t("login")}: <code>{cred.email}</code></span>
          <span>{t("password")}: <code>{cred.password}</code></span>
          <div className="actions">
            <button className="btn ghost" onClick={() => navigator.clipboard?.writeText(`${cred.email}\n${cred.password}`).catch(() => undefined)}>{t("copy")}</button>
            <button className="btn ghost" onClick={() => setCred(null)}>{t("hide")}</button>
          </div>
        </div>
      )}
      <form onSubmit={onCreate} style={{ display: "grid", gap: 12 }}>
        <label>{t("name")}<input name="name" maxLength={40} placeholder={t("namePlaceholder")} required /></label>
        <span className="muted">{t("pickClasses")}</span>
        <ClassPicker classes={classes} value={selected} onChange={setSelected} />
        <button className="btn" aria-busy={busy} disabled={busy || selected.length === 0}>{t("create")}</button>
      </form>
      <div className="list">
        {devices.map((d) => (
          <div className="card" key={d.uid}>
            <strong>{d.name}</strong>
            <div className="actions">{d.classIds.map((id) => <span key={id} className="chip">{nameOf(id)}</span>)}</div>
            {editing?.uid === d.uid ? (
              <>
                <ClassPicker classes={classes} value={editing.ids} onChange={(ids) => setEditing({ uid: d.uid, ids })} />
                <div className="actions">
                  <button className="btn" aria-busy={busy} disabled={busy || editing.ids.length === 0} onClick={() => run(async () => { await setClassDeviceClasses({ schoolId, uid: d.uid, classIds: editing.ids }); setEditing(null); })}>{t("save")}</button>
                  <button className="btn ghost" onClick={() => setEditing(null)}>{t("cancel")}</button>
                </div>
              </>
            ) : (
              <div className="actions">
                <button className="btn ghost" onClick={() => setEditing({ uid: d.uid, ids: d.classIds })}>{t("changeClasses")}</button>
                <button className="btn ghost" aria-busy={busy} disabled={busy} onClick={() => window.confirm(t("confirmReset")) && run(async () => { const r = await resetClassDevicePassword({ schoolId, uid: d.uid }); setCred({ name: d.name, ...r }); })}>{t("newPassword")}</button>
                <button className="btn ghost danger" aria-busy={busy} disabled={busy} onClick={() => window.confirm(t("confirmRemove", { name: d.name })) && run(async () => { await removeMember({ schoolId, uid: d.uid }); })}>{t("remove")}</button>
              </div>
            )}
          </div>
        ))}
      </div>
      </div>
    </details>
  );
}
