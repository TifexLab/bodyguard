"use client";

import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { AdminSchoolList } from "@/components/AdminSchoolList";
import { MySchools } from "@/components/MySchools";
import { useIsAdmin } from "@/components/useIsAdmin";
import { Link } from "@/i18n/navigation";

export default function HomePage() {
  const t = useTranslations("Home");
  const { user, loading } = useAuth();
  const { admin, ready } = useIsAdmin();

  return (
    <main className={user && user.emailVerified && ready ? (admin ? "wide narrow" : "wide home") : "auth"}>
      {!user && <h1>{t("title")}</h1>}
      {!user && <p className="muted">{t("subtitle")}</p>}
      {loading ? <p className="muted" role="status">{t("loading")}</p> : !user ? (
        <div className="card">
          <Link className="btn" href="/login">{t("login")}</Link>
          <Link className="btn ghost" href="/register">{t("register")}</Link>
        </div>
      ) : !user.emailVerified ? (
        <div className="card">
          <p>{t("needVerify")}</p>
          <Link className="btn" href="/verify">{t("verify")}</Link>
        </div>
      ) : !ready ? <p className="muted" role="status">{t("loading")}</p> : admin ? (
        <AdminSchoolList />
      ) : (
        <MySchools user={user} />
      )}
    </main>
  );
}
