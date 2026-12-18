"use client";

import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/firebase/client";
import { claimInvites } from "@/firebase/api";

export type SchoolRow = { id: string; name: string; role?: string; pending: boolean; joinCode?: string };
const STAFF_ADMIN = ["director", "deputy", "assistant"];

/**
 * Lists the user's schools and requests. The list is read straight away (in parallel); accepting pending staff
 * invites for the verified e-mail runs in the background and refreshes the list only when something was claimed,
 * so the home page never waits for a cold Cloud Function.
 */
export function useMySchools(user: User) {
  const [rows, setRows] = useState<SchoolRow[] | null>(null);
  const [claiming, setClaiming] = useState(true);

  const reload = useCallback(async () => {
    const profile = await getDoc(doc(db, "users", user.uid));
    const ids: string[] = profile.get("schoolIds") ?? [];
    const found = await Promise.all(ids.map(async (id): Promise<SchoolRow | null> => {
      const member = await getDoc(doc(db, "schools", id, "members", user.uid));
      if (!member.exists()) return null;
      if (member.get("status") === "pending") return { id, name: member.get("schoolName") ?? "", pending: true };
      if (member.get("status") !== "active") return null;
      const school = await getDoc(doc(db, "schools", id));
      const role = member.get("role") as string;
      return { id, name: school.get("name") ?? "", role, pending: false, joinCode: STAFF_ADMIN.includes(role) ? school.get("joinCode") : undefined };
    }));
    setRows(found.filter((r): r is SchoolRow => r !== null));
  }, [user]);

  useEffect(() => {
    let live = true;
    reload().catch(() => live && setRows([]));
    (async () => {
      try {
        await user.getIdToken(true); // the token may predate e-mail verification
        const { claimed } = await claimInvites();
        if (claimed > 0) { await user.getIdToken(true); await reload(); }
      } catch {
        /* offline or not configured: the list above still works */
      } finally {
        if (live) setClaiming(false);
      }
    })();
    return () => { live = false; };
  }, [user, reload]);

  return { rows, reload, claiming };
}
