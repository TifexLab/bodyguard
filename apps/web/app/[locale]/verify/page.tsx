"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { sendEmailVerification, signOut } from "firebase/auth";
import { auth } from "@/firebase/client";
import { useAuth } from "@/components/AuthProvider";
import { useRouter } from "@/i18n/navigation";

export default function VerifyPage() {
  const t = useTranslations("Auth");
  const { user, loading } = useAuth();
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
    if (user?.emailVerified) router.replace("/");
  }, [user, loading, router]);

  async function recheck() {
    await auth.currentUser?.reload();
    await auth.currentUser?.getIdToken(true);
    if (auth.currentUser?.emailVerified) router.replace("/");
    else setMsg("notYet");
  }

  async function resend() {
    try {
      await sendEmailVerification(auth.currentUser!);
      setMsg("resent");
    } catch {
      setMsg("tooManyRequests");
    }
  }

  return (
    <main className="auth">
      <h1>{t("verifyTitle")}</h1>
      <div className="card">
        <p>{t("verifyText", { email: user?.email ?? "" })}</p>
        {msg && <p role="status" className="ok">{t(`verifyMsg.${msg}`)}</p>}
        <button className="btn" onClick={recheck}>{t("verifiedDone")}</button>
        <button className="btn ghost" onClick={resend}>{t("resend")}</button>
        <button className="btn ghost" onClick={() => signOut(auth).then(() => router.replace("/login"))}>{t("logout")}</button>
      </div>
    </main>
  );
}
