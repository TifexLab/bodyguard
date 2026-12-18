"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/firebase/client";
import { useAuth } from "@/components/AuthProvider";
import { useIsAdmin } from "@/components/useIsAdmin";
import { AdministrationMenu, administrationItems } from "@/components/SchoolMenu";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";

/** Administration of one school: the management pages as cells. Every card goes back here, this page goes back to the school. */
export default function AdministrationPage() {
  const t = useTranslations("School");
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user } = useAuth();
  const { admin, ready } = useIsAdmin();
  const [role, setRole] = useState<string | null | undefined>(undefined); // undefined = still loading

  useEffect(() => {
    if (!user || !ready) return;
    getDoc(doc(db, "schools", schoolId, "members", user.uid)).then((m) => setRole(m.get("status") === "active" ? (m.get("role") ?? null) : null), () => setRole(null));
  }, [user, ready, schoolId]);

  if (role === undefined) return null;
  const noAccess = !admin && administrationItems(schoolId, role, false, (k) => k).length === 0;
  if (noAccess) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  return (
    <main className="wide">
      <BackLink href={`/school/${schoolId}`} />
      <div className="hdr"><h1>{t("administration")}</h1></div>
      <AdministrationMenu schoolId={schoolId} role={role} admin={admin} />
    </main>
  );
}
