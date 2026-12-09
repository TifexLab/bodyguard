"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

/** One level up: an arrow and "Back", placed right under the top bar. */
export function BackLink({ href }: { href: string }) {
  const t = useTranslations("Common");
  return <Link className="back" href={href}><span aria-hidden="true">←</span> {t("back")}</Link>;
}
