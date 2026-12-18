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
      // Both documents are requested at once; the school document is readable only by active members (a pending one fails and is ignored).
      const [member, school] = await Promise.all([
        getDoc(doc(db, "schools", id, "members", user.uid)),
        getDoc(doc(db, "schools", id)).catch(() => null),
      ]);
      if (!member.exists()) return null;
      if (member.get("status") === "pending") return { id, name: member.get("schoolName") ?? "", pending: true };
      if (member.get("status") !== "active" || !school) return null;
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
        // Pending staff invites are claimed once per browser session (and only for a verified e-mail), not on every page open:
        // a forced token refresh plus a possibly cold Cloud Function call is the slowest thing the home page does.
        const flag = `bg.invites.${user.uid}`;
        let done = false;
        try { done = sessionStorage.getItem(flag) === "1"; } catch { /* storage blocked */ }
        if (done) return;
        await user.getIdToken(true); // the token may predate e-mail verification
        const { claimed } = await claimInvites();
        const verified = (await user.getIdTokenResult()).claims.email_verified === true; // from the refreshed token
        if (verified) { try { sessionStorage.setItem(flag, "1"); } catch { /* ignore */ } }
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
