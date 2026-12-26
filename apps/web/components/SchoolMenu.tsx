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

/** The management pages of one school (Administration): shown on their own page so that "Back" from a card returns to this list. */
export function administrationItems(schoolId: string, role: string | null, admin: boolean, t: (k: string) => string): Item[] {
  const leadership = admin || (role !== null && LEADERSHIP.includes(role));
  const base = `/school/${schoolId}`;
  const staffView = role !== "parent" && role !== "gate";
  const device = role === "classroom";
  return [
    ...(leadership ? [{ href: `${base}/members`, label: t("members"), hint: t("membersHint") }] : []),
    ...(staffView && !device && (leadership || role !== null) ? [{ href: `${base}/classes`, label: t("classes"), hint: t("classesHint") }] : []),
    ...(leadership ? [{ href: `${base}/pickup-settings`, label: t("pickupSettings"), hint: t("pickupSettingsHint") }] : []),
    ...(leadership ? [{ href: `${base}/readers`, label: t("readers"), hint: t("readersHint") }] : []),
    ...(leadership || role === "teacher" ? [{ href: `${base}/reports`, label: t("reports"), hint: t("reportsHint") }] : []),
    ...(leadership || role === "teacher" ? [{ href: `${base}/chips`, label: t("chips"), hint: t("chipsHint") }] : []),
    ...(leadership || role === "teacher" ? [{ href: `${base}/children`, label: t("children"), hint: t("childrenHint") }] : []),
  ];
}

/** The Administration page content: one cell per management page. */
export function AdministrationMenu({ schoolId, role, admin = false }: { schoolId: string; role: string | null; admin?: boolean }) {
  const t = useTranslations("School");
  return <div className="list">{administrationItems(schoolId, role, admin, t).map((i) => <Cell key={i.href} item={i} />)}</div>;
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
  const administration = administrationItems(schoolId, role, admin, t);
  return (
    <div className="list">
      {main.map((i) => <Cell key={i.href} item={i} primary />)}
      {administration.length > 0 && <Cell item={{ href: `${base}/administration`, label: t("administration"), hint: t("administrationHint") }} />}
    </div>
  );
}
