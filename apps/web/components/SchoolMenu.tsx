"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

const LEADERSHIP = ["director", "deputy", "assistant"];

/** The actions of one school as cells; what is shown depends on the role (admin acts as leadership). */
export function SchoolMenu({ schoolId, role, admin = false }: { schoolId: string; role: string | null; admin?: boolean }) {
  const t = useTranslations("School");
  const leadership = admin || (role !== null && LEADERSHIP.includes(role));
  const base = `/school/${schoolId}`;
  const items = [
    ...(leadership ? [{ href: `${base}/members`, label: t("members"), hint: t("membersHint") }] : []),
    ...(role !== "parent" ? [{ href: `${base}/classes`, label: t("classes"), hint: t("classesHint") }] : []),
    ...(leadership || role === "teacher" ? [{ href: `${base}/children`, label: t("children"), hint: t("childrenHint") }] : []),
    ...(role === "parent" ? [{ href: `${base}/children`, label: t("myChildren"), hint: t("myChildrenHint") }] : []),
  ];
  return (
    <div className="list">
      {items.map((i) => (
        <Link key={i.href + i.label} className="row" href={i.href}>
          <span><strong>{i.label}</strong><br /><span className="muted">{i.hint}</span></span>
          <span className="muted">›</span>
        </Link>
      ))}
    </div>
  );
}
