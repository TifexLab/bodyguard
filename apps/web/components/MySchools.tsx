"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { User } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/firebase/client";
import { claimInvites } from "@/firebase/api";
import { Link } from "@/i18n/navigation";
import { JoinSchool } from "./JoinSchool";

type Row = { id: string; name: string; role?: string; pending: boolean; joinCode?: string; canManage: boolean; hasClasses: boolean };
const STAFF_ADMIN = ["director", "deputy", "assistant"];

/** Accepts pending staff invites for this verified e-mail, then lists the user's schools and requests. */
export function MySchools({ user, hideJoin = false }: { user: User; hideJoin?: boolean }) {
  const t = useTranslations("MySchools");
  const [rows, setRows] = useState<Row[] | null>(null);

  const load = useCallback(async () => {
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
      const member = await getDoc(doc(db, "schools", id, "members", user.uid));
      if (!member.exists()) continue;
      if (member.get("status") === "pending") {
        out.push({ id, name: member.get("schoolName") ?? "", pending: true, canManage: false, hasClasses: false });
      } else if (member.get("status") === "active") {
        const school = await getDoc(doc(db, "schools", id));
        const role = member.get("role") as string;
        const staff = STAFF_ADMIN.includes(role);
        out.push({ id, name: school.get("name") ?? "", role, pending: false, canManage: staff, hasClasses: role !== "parent", joinCode: staff ? school.get("joinCode") : undefined });
      }
    }
    setRows(out);
  }, [user]);

  useEffect(() => {
    load().catch(() => setRows([]));
  }, [load]);

  if (rows === null) return null;
  return (
    <>
      {rows.map((r) => (
        <div key={r.id}>
          <strong>{r.name}</strong>{" "}
          <span className="muted">· {r.pending ? t("pending") : t(`roles.${r.role}`)}</span>
          {r.joinCode && <div className="muted">{t("joinCode")}: <span className="code">{r.joinCode}</span></div>}
          {r.canManage && <div><Link href={`/school/${r.id}/members`}>{t("manageMembers")}</Link></div>}
          {r.hasClasses && <div><Link href={`/school/${r.id}/classes`}>{t("classes")}</Link></div>}
          {r.role === "parent" && <div><Link href={`/school/${r.id}/children`}>{t("children")}</Link></div>}
          {!r.pending && r.role && ["director", "deputy", "assistant", "teacher"].includes(r.role) && <div><Link href={`/school/${r.id}/children`}>{t("reviewChildren")}</Link></div>}
        </div>
      ))}
      {rows.length === 0 && !hideJoin && <JoinSchool onJoined={load} />}
    </>
  );
}
