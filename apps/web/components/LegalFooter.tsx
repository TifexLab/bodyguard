import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { OPERATOR } from "@/lib/legal";

export async function LegalFooter() {
  const t = await getTranslations("Legal");
  return (
    <footer className="legal-footer">
      <nav><Link href="/privacy">{t("privacy")}</Link><Link href="/terms">{t("terms")}</Link></nav>
      <p>{OPERATOR.name} · {OPERATOR.email}</p>
    </footer>
  );
}
