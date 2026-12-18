"use client";

import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/firebase/client";

export type MyChild = { id: string; firstName: string; lastName: string; className: string; classId: string; status: string; familyId: string | null; addedBy: string; presentAtMs: number };

/**
 * The children the signed-in user may see: those they added (also older ones without viewerIds)
 * and those of families they belong to (guardian or member). Updates live.
 */
export function useMyChildren(schoolId: string, uid: string | undefined, enabled: boolean) {
  const [children, setChildren] = useState<MyChild[] | null>(null);
  useEffect(() => {
    if (!uid || !enabled) return;
    const col = collection(db, "schools", schoolId, "children");
    const parts: Record<string, MyChild[]> = { own: [], family: [] };
    const seen = { own: false, family: false };
    const publish = () => {
      if (!seen.own || !seen.family) return;
      const map = new Map<string, MyChild>();
      for (const c of [...parts.own, ...parts.family]) map.set(c.id, c);
      setChildren([...map.values()]);
    };
    const toChild = (d: { id: string; get: (f: string) => unknown }): MyChild => ({
      id: d.id, firstName: String(d.get("firstName") ?? ""), lastName: String(d.get("lastName") ?? ""), className: String(d.get("className") ?? ""),
      classId: String(d.get("classId") ?? ""), status: String(d.get("status") ?? ""), familyId: (d.get("familyId") as string | null) ?? null, addedBy: String(d.get("addedBy") ?? ""),
      presentAtMs: (d.get("presentAt") as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0,
    });
    const un1 = onSnapshot(query(col, where("addedBy", "==", uid)), (s) => { parts.own = s.docs.map(toChild); seen.own = true; publish(); }, () => { seen.own = true; publish(); });
    const un2 = onSnapshot(query(col, where("viewerIds", "array-contains", uid)), (s) => { parts.family = s.docs.map(toChild); seen.family = true; publish(); }, () => { seen.family = true; publish(); });
    return () => { un1(); un2(); };
  }, [schoolId, uid, enabled]);
  return children;
}
