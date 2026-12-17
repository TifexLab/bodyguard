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
 * then one "Administration" cell holding the management pages (the user's own children are under "My children" in the user menu).
 */
export function SchoolMenu({ schoolId, role, admin = false }: { schoolId: string; role: string | null; admin?: boolean }) {
  const t = useTranslations("School");
  const leadership = admin || (role !== null && LEADERSHIP.includes(role));
  const base = `/school/${schoolId}`;
  const staffView = role !== "parent" && role !== "gate";
  const device = role === "classroom"; // shared class tablet: only its class screen
  const main: Item[] = [
    ...(staffView && (leadership || role !== null) ? [{ href: `${base}/class`, label: t("classView"), hint: t("classViewHint") }] : []),
    ...(role === "gate" || leadership ? [{ href: `${base}/gate`, label: t("gate"), hint: t("gateHint") }] : []),
  ];
  const administration: Item[] = [
    ...(leadership ? [{ href: `${base}/members`, label: t("members"), hint: t("membersHint") }] : []),
    ...(staffView && !device && (leadership || role !== null) ? [{ href: `${base}/classes`, label: t("classes"), hint: t("classesHint") }] : []),
    ...(leadership ? [{ href: `${base}/pickup-settings`, label: t("pickupSettings"), hint: t("pickupSettingsHint") }] : []),
    ...(leadership ? [{ href: `${base}/readers`, label: t("readers"), hint: t("readersHint") }] : []),
    ...(leadership || role === "teacher" ? [{ href: `${base}/chips`, label: t("chips"), hint: t("chipsHint") }] : []),
    ...(leadership || role === "teacher" ? [{ href: `${base}/children`, label: t("children"), hint: t("childrenHint") }] : []),
  ];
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
    </div>
  );
}
