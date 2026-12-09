"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { User } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/firebase/client";
import { claimInvites } from "@/firebase/api";

type Row = { id: string; name: string; role: string; joinCode?: string };
const STAFF_ADMIN = ["director", "deputy", "assistant"];

/** Accepts pending staff invites for this verified e-mail, then lists the user's schools. */
export function MySchools({ user }: { user: User }) {
  const t = useTranslations("MySchools");
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await user.getIdToken(true); // the token may predate e-mail verification
        const { claimed } = await claimInvites();
        if (claimed > 0) await user.getIdToken(true);
      } catch {
        /* offline or not configured: still try to list */
      }
      const profile = await getDoc(doc(db, "users", user.uid));
      const ids: string[] = profile.get("schoolIds") ?? [];
      const out: Row[] = [];
      for (const id of ids) {
        const [school, member] = await Promise.all([getDoc(doc(db, "schools", id)), getDoc(doc(db, "schools", id, "members", user.uid))]);
        if (!school.exists() || member.get("status") !== "active") continue;
        const role = member.get("role") as string;
        out.push({ id, name: school.get("name"), role, joinCode: STAFF_ADMIN.includes(role) ? school.get("joinCode") : undefined });
      }
      if (!cancelled) setRows(out);
    })().catch(() => !cancelled && setRows([]));
    return () => { cancelled = true; };
  }, [user]);

  if (rows === null) return null;
  if (rows.length === 0) return <p className="muted">{t("none")}</p>;
  return (
    <>
      {rows.map((r) => (
        <div key={r.id}>
          <strong>{r.name}</strong> <span className="muted">· {t(`roles.${r.role}`)}</span>
          {r.joinCode && <div className="muted">{t("joinCode")}: <span className="code">{r.joinCode}</span></div>}
        </div>
      ))}
    </>
  );
}
