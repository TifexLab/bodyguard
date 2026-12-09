"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { signOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "@/firebase/client";
import { routing } from "@/i18n/routing";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { useAuth } from "./AuthProvider";
import { useIsAdmin } from "./useIsAdmin";

type MySchool = { id: string; name: string };

/** Top bar: brand, "Signed in: name" menu (schools, profile, language, sign out). Languages come from routing.locales. */
export function AppHeader() {
  const t = useTranslations("Header");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuth();
  const { admin } = useIsAdmin();
  const [open, setOpen] = useState(false);
  const [schools, setSchools] = useState<MySchool[] | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  // The user's schools are loaded when the menu is first opened (admin sees the whole list on the home page instead).
  useEffect(() => {
    if (!open || !user || admin || schools !== null) return;
    (async () => {
      try {
        const ids: string[] = (await getDoc(doc(db, "users", user.uid))).get("schoolIds") ?? [];
        const out: MySchool[] = [];
        for (const id of ids) {
          const m = await getDoc(doc(db, "schools", id, "members", user.uid));
          if (m.get("status") !== "active") continue;
          out.push({ id, name: (await getDoc(doc(db, "schools", id))).get("name") ?? "" });
        }
        setSchools(out);
      } catch {
        setSchools([]);
      }
    })();
  }, [open, user, admin, schools]);

  const langName = (code: string) => {
    try {
      const n = new Intl.DisplayNames([code], { type: "language" }).of(code) ?? code;
      return n.charAt(0).toLocaleUpperCase(code) + n.slice(1);
    } catch {
      return code;
    }
  };
  const name = user?.displayName || user?.email || "";
  const close = () => setOpen(false);

  return (
    <header className="topbar">
      <Link href="/" className="brand">BodyGuard</Link>
      <div className="menu" ref={box}>
        {user && user.emailVerified ? (
          <button className="who" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
            <span className="muted">{t("signedIn")}:</span> <strong>{name}</strong> <span aria-hidden>▾</span>
          </button>
        ) : (
          <button className="who" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
            {langName(locale)} <span aria-hidden>▾</span>
          </button>
        )}
        {open && (
          <div className="dropdown" role="menu">
            {user && user.emailVerified && (
              <>
                {admin ? (
                  <>
                    <Link role="menuitem" href="/" onClick={close}>{t("schoolList")}</Link>
                    <Link role="menuitem" href="/admin/reader" onClick={close}>{t("reader")}</Link>
                  </>
                ) : (
                  <>
                    <div className="group">{t("chooseSchool")}</div>
                    {schools === null && <span className="muted pad">…</span>}
                    {schools?.length === 0 && <span className="muted pad">{t("noSchools")}</span>}
                    {schools?.map((s) => <Link key={s.id} role="menuitem" href={`/school/${s.id}`} onClick={close}>{s.name}</Link>)}
                  </>
                )}
                <Link role="menuitem" href="/profile" onClick={close}>{t("profile")}</Link>
                {!admin && <Link role="menuitem" href="/my-children" onClick={close}>{t("myChildren")}</Link>}
                <hr />
              </>
            )}
            <div className="group">{t("language")}</div>
            {routing.locales.map((l) => (
              <button key={l} role="menuitemradio" aria-checked={l === locale} className={l === locale ? "on" : undefined}
                onClick={() => { close(); router.replace(pathname, { locale: l }); }}>
                {langName(l)}{l === locale && " ✓"}
              </button>
            ))}
            {user && (
              <>
                <hr />
                <button role="menuitem" onClick={async () => { close(); await signOut(auth); router.replace("/"); }}>{t("logout")}</button>
              </>
            )}
            {!user && (
              <>
                <hr />
                <Link role="menuitem" href="/login" onClick={close}>{t("login")}</Link>
                <Link role="menuitem" href="/register" onClick={close}>{t("register")}</Link>
              </>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
