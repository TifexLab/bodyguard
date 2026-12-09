"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

const LEADERSHIP = ["director", "deputy", "assistant"];

type Item = { href: string; label: string; hint: string };

function Cell({ item, primary = false }: { item: Item; primary?: boolean }) {
  return (
    <Link className={`row${primary ? " primary" : ""}`} href={item.href}>
      <span><strong>{item.label}</strong><br /><span className="muted">{item.hint}</span></span>
      <span className="arrow">›</span>
    </Link>
  );
}

/**
 * The actions of one school as cells (the admin acts as leadership): Class and Gate first,
 * then one "Administration" cell holding the management pages, then the user's own children.
 */
export function SchoolMenu({ schoolId, role, admin = false }: { schoolId: string; role: string | null; admin?: boolean }) {
  const t = useTranslations("School");
  const leadership = admin || (role !== null && LEADERSHIP.includes(role));
  const base = `/school/${schoolId}`;
  const staffView = role !== "parent" && role !== "gate";
  const main: Item[] = [
    ...(staffView && (leadership || role !== null) ? [{ href: `${base}/class`, label: t("classView"), hint: t("classViewHint") }] : []),
    ...(role === "gate" || leadership ? [{ href: `${base}/gate`, label: t("gate"), hint: t("gateHint") }] : []),
  ];
  const administration: Item[] = [
    ...(leadership ? [{ href: `${base}/members`, label: t("members"), hint: t("membersHint") }] : []),
    ...(staffView && (leadership || role !== null) ? [{ href: `${base}/classes`, label: t("classes"), hint: t("classesHint") }] : []),
    ...(leadership || role === "teacher" ? [{ href: `${base}/children`, label: t("children"), hint: t("childrenHint") }] : []),
  ];
  // Anyone with a role may also be a parent: own children are open to every active member.
  const own: Item[] = role !== null ? [{ href: `${base}/my-children`, label: t("myChildren"), hint: t("myChildrenHint") }] : [];

  return (
    <div className="list">
      {main.map((i) => <Cell key={i.href} item={i} primary />)}
      {administration.length > 0 && (
        <details className="acc">
          <summary>
            <span><strong>{t("administration")}</strong><br /><span className="muted">{t("administrationHint")}</span></span>
            <span className="arrow">›</span>
          </summary>
          <div className="list">{administration.map((i) => <Cell key={i.href} item={i} />)}</div>
        </details>
      )}
      {own.map((i) => <Cell key={i.href} item={i} />)}
    </div>
  );
}
