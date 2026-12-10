"use client";

import { BackLink } from "@/components/BackLink";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { updateProfile } from "firebase/auth";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { db } from "@/firebase/client";
import { ChangePassword } from "@/components/ChangePassword";
import { DeleteAccount } from "@/components/DeleteAccount";
import { useAuth } from "@/components/AuthProvider";
import { Link, useRouter } from "@/i18n/navigation";

const RELATIONS = ["mother", "father", "grandmother", "grandfather", "aunt", "uncle", "sibling", "other"];

/** Own profile: name and phone number (the e-mail is fixed, it identifies the account). */
export default function ProfilePage() {
  const t = useTranslations("Profile");
  const tr = useTranslations("Relations");
  const { user, loading, refresh } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<{ firstName: string; lastName: string; phone: string; relation: string } | null>(null);
  const [msg, setMsg] = useState<"saved" | "failed" | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user) return router.replace("/login");
    getDoc(doc(db, "users", user.uid)).then((s) =>
      setData({ firstName: s.get("firstName") ?? "", lastName: s.get("lastName") ?? "", phone: s.get("phone") ?? "", relation: s.get("relation") ?? "" }),
    );
  }, [user, loading, router]);

  async function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!user) return;
    const f = new FormData(e.currentTarget);
    const firstName = String(f.get("firstName")).trim();
    const lastName = String(f.get("lastName")).trim();
    const relation = String(f.get("relation"));
    const phone = String(f.get("phone")).trim().replace(/[^\d+ ()-]/g, "").slice(0, 30);
    setMsg(null);
    try {
      await updateDoc(doc(db, "users", user.uid), { firstName, lastName, phone, relation });
      await updateProfile(user, { displayName: `${firstName} ${lastName}` });
      refresh();
      setData({ firstName, lastName, phone, relation });
      setMsg("saved");
    } catch {
      setMsg("failed");
    }
  }

  if (!user || !data) return null;
  return (
    <main className="auth">
      <BackLink href="/" />
      <h1>{t("title")}</h1>
      <form className="card" onSubmit={onSave}>
        <label>{t("email")}<input value={user.email ?? ""} readOnly disabled /></label>
        <label>{t("firstName")}<input name="firstName" defaultValue={data.firstName} maxLength={60} required /></label>
        <label>{t("lastName")}<input name="lastName" defaultValue={data.lastName} maxLength={60} required /></label>
        <label>{t("relation")}
          <select name="relation" defaultValue={data.relation} required>
            <option value="" disabled>{t("chooseRelation")}</option>
            {RELATIONS.map((r) => <option key={r} value={r}>{tr(r)}</option>)}
          </select>
        </label>
        <p className="muted">{t("relationHint")}</p>
        <label>{t("phone")}<input name="phone" type="tel" defaultValue={data.phone} maxLength={30} autoComplete="tel" placeholder="+421 …" /></label>
        {msg && <p role={msg === "failed" ? "alert" : "status"} className={msg === "failed" ? "err" : "ok"}>{t(msg)}</p>}
        <button className="btn">{t("save")}</button>
      </form>
      <ChangePassword user={user} />
      <DeleteAccount user={user} />
    </main>
  );
}
