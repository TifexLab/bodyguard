"use client";

import { useTranslations } from "next-intl";
import type { User } from "firebase/auth";
import { useEffect } from "react";
import { Link, useRouter } from "@/i18n/navigation";
import { useMySchools } from "./useMySchools";
import { PickupPanel } from "./PickupPanel";
import { JoinSchool } from "./JoinSchool";

/**
 * Home page of a signed-in non-admin user: pickup first (one panel per school the user belongs to),
 * then the list of schools, then joining another school with a code.
 */
export function MySchools({ user }: { user: User }) {
  const t = useTranslations("MySchools");
  const { rows, reload } = useMySchools(user);
  const router = useRouter();
  // A shared class tablet goes straight to its class screen.
  const deviceSchool = rows?.find((r) => !r.pending && r.role === "classroom")?.id;
  useEffect(() => {
    if (deviceSchool) router.replace(`/school/${deviceSchool}/class`);
  }, [deviceSchool, router]);
  if (rows === null) return null;
  const active = rows.filter((r) => !r.pending);

  return (
    <>
      {active.map((r) => <PickupPanel key={r.id} schoolId={r.id} schoolName={active.length > 1 ? r.name : undefined} hideEmpty={r.role !== "parent"} />)}
      {rows.length > 0 && (
        <section className="card">
          <h2>{t("title")}</h2>
          <div className="list">
            {rows.map((r) => r.pending ? (
              <div key={r.id} className="row"><span><strong>{r.name}</strong><br /><span className="muted">{t("pending")}</span></span></div>
            ) : (
              <Link key={r.id} className="row primary" href={`/school/${r.id}`}>
                <span>
                  <strong>{r.name}</strong><br />
                  <span className="muted">{t(`roles.${r.role}`)}{r.joinCode ? ` · ${t("joinCode")}: ${r.joinCode}` : ""}</span>
                </span>
                <span className="arrow">›</span>
              </Link>
            ))}
          </div>
        </section>
      )}
      <details className="join" open={rows.length === 0}>
        <summary>{t("joinAnother")}</summary>
        <JoinSchool onJoined={reload} />
      </details>
    </>
  );
}
