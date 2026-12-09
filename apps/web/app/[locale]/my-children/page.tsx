"use client";

import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { BackLink } from "@/components/BackLink";
import { MyChildren } from "@/components/MyChildren";
import { JoinSchool } from "@/components/JoinSchool";
import { useMySchools } from "@/components/useMySchools";
import type { User } from "firebase/auth";

function List({ user }: { user: User }) {
  const t = useTranslations("Children");
  const { rows, reload } = useMySchools(user);
  if (rows === null) return null;
  const active = rows.filter((r) => !r.pending);
  if (active.length === 0) return <><p className="muted">{t("noSchool")}</p><div className="card"><JoinSchool onJoined={reload} /></div></>;
  return <>{active.map((r) => <MyChildren key={r.id} schoolId={r.id} schoolName={active.length > 1 ? r.name : undefined} />)}</>;
}

/** "My children" from the user menu: the children of the signed-in user in each of their schools, with adding. */
export default function MyChildrenAllPage() {
  const t = useTranslations("Children");
  const { user } = useAuth();
  return (
    <main className="wide narrow">
      <BackLink href="/" />
      <h1>{t("titleParent")}</h1>
      {user?.emailVerified ? <List user={user} /> : null}
    </main>
  );
}
