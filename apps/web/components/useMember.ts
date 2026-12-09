"use client";

import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/firebase/client";
import { useAuth } from "./AuthProvider";
import { useIsAdmin } from "./useIsAdmin";

export type Me = { role: string; classIds: string[]; admin: boolean };

/** The signed-in user's active membership in one school. The platform admin acts with leadership rights. */
export function useMember(schoolId: string) {
  const { user } = useAuth();
  const { admin, ready } = useIsAdmin();
  const [state, setState] = useState<{ me: Me | null; denied: boolean }>({ me: null, denied: false });
  useEffect(() => {
    if (!user || !ready) return;
    if (admin) return setState({ me: { role: "director", classIds: [], admin: true }, denied: false });
    getDoc(doc(db, "schools", schoolId, "members", user.uid)).then(
      (m) => setState(m.get("status") === "active" ? { me: { role: m.get("role"), classIds: m.get("classIds") ?? [], admin: false }, denied: false } : { me: null, denied: true }),
      () => setState({ me: null, denied: true }),
    );
  }, [user, ready, admin, schoolId]);
  return { user, ...state };
}
