"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/firebase/client";
import { useAuth } from "@/components/AuthProvider";
import { useIsAdmin } from "@/components/useIsAdmin";
import { SchoolMenu } from "@/components/SchoolMenu";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/BackLink";
import { Skeleton } from "@/components/Skeleton";

const STAFF_ADMIN = ["director", "deputy", "assistant"];

/** One school: what the admin or school leadership can do with it. */
export default function SchoolPage() {
  const t = useTranslations("School");
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user } = useAuth();
  const { admin, ready } = useIsAdmin();
  const [school, setSchool] = useState<{ name: string; joinCode?: string } | null>(null);
  const [role, setRole] = useState<string | null | undefined>(undefined); // undefined = still loading
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    if (!user || !ready) return;
    getDoc(doc(db, "schools", schoolId)).then(
      (s) => (s.exists() ? setSchool({ name: s.get("name"), joinCode: s.get("joinCode") }) : setDenied(true)),
      () => setDenied(true),
    );
    getDoc(doc(db, "schools", schoolId, "members", user.uid)).then((m) => setRole(m.get("status") === "active" ? (m.get("role") ?? null) : null), () => setRole(null));
  }, [user, ready, schoolId]);

  if (denied) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!school || role === undefined) return <Skeleton />;
  // The school view is for staff only; a parent (or a non-member) has just the pickup home page.
  if (!admin && (role === null || role === "parent")) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;

  const leadership = admin || (role !== null && STAFF_ADMIN.includes(role));

  return (
    <main className="wide">
      <BackLink href="/" />
      <div className="hdr">
        <h1>{school.name}</h1>
        {leadership && school.joinCode && <p className="sub">{t("joinCode")}: <span className="code">{school.joinCode}</span></p>}
      </div>
      <SchoolMenu schoolId={schoolId} role={role} admin={admin} />
    </main>
  );
}
