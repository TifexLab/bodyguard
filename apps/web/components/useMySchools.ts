"use client";

import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/firebase/client";
import { claimInvites } from "@/firebase/api";

export type SchoolRow = { id: string; name: string; role?: string; pending: boolean; joinCode?: string };
const STAFF_ADMIN = ["director", "deputy", "assistant"];

/** Accepts pending staff invites for this verified e-mail, then lists the user's schools and requests. */
export function useMySchools(user: User) {
  const [rows, setRows] = useState<SchoolRow[] | null>(null);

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
    const out: SchoolRow[] = [];
    for (const id of ids) {
      const member = await getDoc(doc(db, "schools", id, "members", user.uid));
      if (!member.exists()) continue;
      if (member.get("status") === "pending") {
        out.push({ id, name: member.get("schoolName") ?? "", pending: true });
      } else if (member.get("status") === "active") {
        const school = await getDoc(doc(db, "schools", id));
        const role = member.get("role") as string;
        out.push({ id, name: school.get("name") ?? "", role, pending: false, joinCode: STAFF_ADMIN.includes(role) ? school.get("joinCode") : undefined });
      }
    }
    setRows(out);
  }, [user]);

  useEffect(() => {
    load().catch(() => setRows([]));
  }, [load]);

  return { rows, reload: load };
}
