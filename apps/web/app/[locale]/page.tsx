"use client";

import { useTranslations } from "next-intl";
import { signOut } from "firebase/auth";
import { auth } from "@/firebase/client";
import { useAuth } from "@/components/AuthProvider";
import { AdminSchoolList } from "@/components/AdminSchoolList";
import { MySchools } from "@/components/MySchools";
import { useIsAdmin } from "@/components/useIsAdmin";
import { Link } from "@/i18n/navigation";

export default function HomePage() {
  const t = useTranslations("Home");
  const { user, loading } = useAuth();
  const { admin } = useIsAdmin();

  return (
    <main className="auth">
      <h1>{t("title")}</h1>
      <p className="muted">{t("subtitle")}</p>
      {loading ? null : !user ? (
        <div className="card">
          <Link className="btn" href="/login">{t("login")}</Link>
          <Link className="btn ghost" href="/register">{t("register")}</Link>
        </div>
      ) : !user.emailVerified ? (
        <div className="card">
          <p>{t("needVerify")}</p>
          <Link className="btn" href="/verify">{t("verify")}</Link>
        </div>
      ) : (
        <>
        {admin && <AdminSchoolList />}
        <div className="card">
          <p>{t("signedIn", { name: user.displayName ?? user.email ?? "" })}</p>
          <MySchools user={user} hideJoin={admin} />
          <button className="btn ghost" onClick={() => signOut(auth)}>{t("logout")}</button>
        </div>
        </>
      )}
    </main>
  );
}
