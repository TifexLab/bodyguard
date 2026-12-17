"use client";

import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { BackLink } from "@/components/BackLink";
import { JoinSchool } from "@/components/JoinSchool";
import { useMySchools } from "@/components/useMySchools";
import { useRouter } from "@/i18n/navigation";
import type { User } from "firebase/auth";

function Body({ user }: { user: User }) {
  const t = useTranslations("MySchools");
  const router = useRouter();
  const { rows } = useMySchools(user);
  const pending = (rows ?? []).filter((r) => r.pending);
  return (
    <>
      {pending.map((r) => <div key={r.id} className="row"><span><strong>{r.name}</strong><br /><span className="muted">{t("pending")}</span></span></div>)}
      <div className="card"><JoinSchool onJoined={() => router.replace("/")} /></div>
    </>
  );
}

/** "Join a school with a code" from the user menu. */
export default function JoinPage() {
  const t = useTranslations("MySchools");
  const { user } = useAuth();
  return (
    <main className="wide narrow">
      <BackLink href="/" />
      <h1>{t("joinAnother")}</h1>
      {user?.emailVerified ? <Body user={user} /> : null}
    </main>
  );
}
