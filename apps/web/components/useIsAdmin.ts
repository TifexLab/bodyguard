"use client";

import { useEffect, useState } from "react";
import { useAuth } from "./AuthProvider";

/** Reads the `admin` custom claim from the ID token (set server-side, see functions/scripts/set-admin.js). */
export function useIsAdmin() {
  const { user, loading } = useAuth();
  const [state, setState] = useState<{ admin: boolean; ready: boolean }>({ admin: false, ready: false });
  useEffect(() => {
    if (loading) return;
    if (!user) return setState({ admin: false, ready: true });
    user.getIdTokenResult().then((t) => setState({ admin: t.claims.admin === true, ready: true }));
  }, [user, loading]);
  return state;
}
