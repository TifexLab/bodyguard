import { useTranslations } from "next-intl";

/** Placeholder shown while a page loads: grey card shapes instead of a blank screen. */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  const t = useTranslations("Common");
  return (
    <main className="wide" aria-busy="true" role="status" aria-label={t("loading")}>
      <div className="skel skel-title" />
      {Array.from({ length: rows }, (_, i) => (
        <div className="card skel-card" key={i} aria-hidden="true">
          <div className="skel skel-line" style={{ width: `${70 - i * 12}%` }} />
          <div className="skel skel-line short" />
        </div>
      ))}
    </main>
  );
}
