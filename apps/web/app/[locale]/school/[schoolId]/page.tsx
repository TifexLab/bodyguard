"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/firebase/client";
import { useAuth } from "@/components/AuthProvider";
import { useIsAdmin } from "@/components/useIsAdmin";
import { Link } from "@/i18n/navigation";

const STAFF_ADMIN = ["director", "deputy", "assistant"];

/** One school: what the admin or school leadership can do with it. */
export default function SchoolPage() {
  const t = useTranslations("School");
  const { schoolId } = useParams<{ schoolId: string }>();
  const { user } = useAuth();
  const { admin, ready } = useIsAdmin();
  const [school, setSchool] = useState<{ name: string; joinCode?: string } | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    if (!user || !ready) return;
    getDoc(doc(db, "schools", schoolId)).then(
      (s) => (s.exists() ? setSchool({ name: s.get("name"), joinCode: s.get("joinCode") }) : setDenied(true)),
      () => setDenied(true),
    );
    getDoc(doc(db, "schools", schoolId, "members", user.uid)).then((m) => setRole(m.get("role") ?? null), () => undefined);
  }, [user, ready, schoolId]);

  if (denied) return <main className="auth"><p className="muted">{t("noAccess")}</p><Link href="/">{t("back")}</Link></main>;
  if (!school) return null;

  const leadership = admin || (role !== null && STAFF_ADMIN.includes(role));
  const items = [
    ...(leadership ? [{ href: `/school/${schoolId}/members`, label: t("members"), hint: t("membersHint") }] : []),
    { href: `/school/${schoolId}/classes`, label: t("classes"), hint: t("classesHint") },
    ...(leadership || role === "teacher" ? [{ href: `/school/${schoolId}/children`, label: t("children"), hint: t("childrenHint") }] : []),
  ];

  return (
    <main className="wide">
      <p><Link href="/">{t("back")}</Link></p>
      <h1>{school.name}</h1>
      {leadership && school.joinCode && <p className="muted">{t("joinCode")}: <span className="code">{school.joinCode}</span></p>}
      <div className="list">
        {items.map((i) => (
          <Link key={i.href} className="row" href={i.href}>
            <span><strong>{i.label}</strong><br /><span className="muted">{i.hint}</span></span>
            <span className="muted">›</span>
          </Link>
        ))}
      </div>
    </main>
  );
}
