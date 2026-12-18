"use client";

import { useTranslations } from "next-intl";
import type { User } from "firebase/auth";
import { useEffect } from "react";
import { Link, useRouter } from "@/i18n/navigation";
import { useMySchools } from "./useMySchools";
import { PickupPanel } from "./PickupPanel";
import { JoinSchool } from "./JoinSchool";

/**
 * Home page of a signed-in non-admin user: pickup (one panel per school the user belongs to) or, for staff,
 * the school links. Joining a school with a code lives in the user menu (/join) once the user is in a school.
 */
export function MySchools({ user }: { user: User }) {
  const t = useTranslations("MySchools");
  const { rows, reload, claiming } = useMySchools(user);
  const router = useRouter();
  // A shared class tablet goes straight to its class screen.
  const deviceSchool = rows?.find((r) => !r.pending && r.role === "classroom")?.id;
  useEffect(() => {
    if (deviceSchool) router.replace(`/school/${deviceSchool}/class`);
  }, [deviceSchool, router]);
  if (rows === null) return <p className="muted" role="status">{t("loading")}</p>;
  const active = rows.filter((r) => !r.pending);

  return (
    <>
      {active.map((r) => <PickupPanel key={r.id} schoolId={r.id} schoolName={active.length > 1 ? r.name : undefined} hideEmpty={r.role !== "parent"} />)}
      {rows.filter((r) => r.pending).map((r) => (
        <div key={r.id} className="row"><span><strong>{r.name}</strong><br /><span className="muted">{t("pending")}</span></span></div>
      ))}
      {/* Without a parent role there is no pickup panel, so the school links are the home page. Others reach their schools and "join a school" in the user menu. */}
      {active.length > 0 && !active.some((r) => r.role === "parent") && (
        <section className="card">
          <h2>{t("title")}</h2>
          <div className="list">
            {active.map((r) => (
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
      {rows.length === 0 && claiming && <p className="muted" role="status">{t("loading")}</p>}
      {rows.length === 0 && !claiming && (
        <section className="card">
          <h2>{t("joinAnother")}</h2>
          <JoinSchool onJoined={reload} />
        </section>
      )}
    </>
  );
}
