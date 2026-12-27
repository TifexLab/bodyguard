import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { routing } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { LEGAL_UPDATED, OPERATOR } from "@/lib/legal";

type Section = { h: string; p: string[] };

export default async function PrivacyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("Legal");
  const sections = t.raw("privacySections") as Section[];
  return (
    <main className="legal">
      <Link className="back" href="/"><span aria-hidden="true">←</span> {t("back")}</Link>
      <h1>{t("privacy")}</h1>
      <p className="muted">{t("updated", { date: LEGAL_UPDATED })}</p>
      {sections.map((s, i) => (
        <section key={i}>
          <h2>{i + 1}. {s.h}</h2>
          {s.p.map((x, j) => <p key={j}>{x}</p>)}
        </section>
      ))}
      <p className="muted">{t("operator", OPERATOR)}</p>
    </main>
  );
}
