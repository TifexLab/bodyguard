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
import { NotificationPanel, needsAttention, useNotifications } from "./NotificationToggle";

type MySchool = { id: string; name: string };

/** Top bar: brand, "Signed in: name" menu (schools, profile, language, sign out). Languages come from routing.locales. */
export function AppHeader() {
  const t = useTranslations("Header");
  const tr = useTranslations("Relations");
  const tn = useTranslations("Notifications");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuth();
  const { admin } = useIsAdmin();
  const [menu, setMenu] = useState<"user" | "alerts" | null>(null);
  const open = menu === "user";
  const [relation, setRelation] = useState<string | null | undefined>(undefined);
  const [schools, setSchools] = useState<MySchool[] | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const verified = !!user && user.emailVerified;
  const notif = useNotifications(verified);

  useEffect(() => {
    if (!menu) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [menu]);

  // Family status is read on every open, so a change made on the profile page shows up.
  useEffect(() => {
    if (!open || !user) return;
    getDoc(doc(db, "users", user.uid)).then((p) => setRelation(p.get("relation") ?? null), () => setRelation(null));
  }, [open, user]);

  // The user's schools are loaded when the menu is opened (admin sees the whole school list on the home page instead).
  useEffect(() => {
    if (!open || !user || admin || schools !== null) return;
    (async () => {
      try {
        const ids: string[] = (await getDoc(doc(db, "users", user.uid))).get("schoolIds") ?? [];
        const out: MySchool[] = [];
        for (const id of ids) {
          const m = await getDoc(doc(db, "schools", id, "members", user.uid));
          if (m.get("status") !== "active") continue;
          if (m.get("role") === "parent") continue; // a parent has no school view: pickup and children are on the home page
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
  const close = () => setMenu(null);

  return (
    <header className="topbar">
      <Link href="/" className="brand">BodyGuard</Link>
      <div className="menus" ref={box}>
        {verified && (
          <div className="menu">
            <button className="alerts" aria-haspopup="dialog" aria-expanded={menu === "alerts"} aria-label={tn("title")} title={tn("title")} onClick={() => setMenu(menu === "alerts" ? null : "alerts")}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"><path d="M12 3 2.5 20h19L12 3Z" /><path d="M12 10v4.5M12 17.4v.1" /></svg>
              {needsAttention(notif.state) && <span className="dot" aria-hidden="true" />}
            </button>
            {menu === "alerts" && <div className="dropdown popup" role="dialog" aria-label={tn("title")}><NotificationPanel n={notif} /></div>}
          </div>
        )}
        <div className="menu">
        {user && user.emailVerified ? (
          <button className="who" aria-haspopup="menu" aria-expanded={open} onClick={() => setMenu(open ? null : "user")}>
            <span className="muted">{t("signedIn")}:</span> <strong>{name}</strong> <span aria-hidden>▾</span>
          </button>
        ) : (
          <button className="who" aria-haspopup="menu" aria-expanded={open} onClick={() => setMenu(open ? null : "user")}>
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
                    {schools?.length !== 0 && <div className="group">{t("chooseSchool")}</div>}
                    {schools === null && <span className="muted pad">…</span>}
                    {schools?.map((s) => <Link key={s.id} role="menuitem" href={`/school/${s.id}`} onClick={close}>{s.name}</Link>)}
                  </>
                )}
                <Link role="menuitem" href="/profile" onClick={close}>{t("profile")}</Link>
                {!admin && <Link role="menuitem" href="/profile" onClick={close}>{relation ? t("familyStatus", { who: tr(relation) }) : t("familyStatusSet")}</Link>}
                <Link role="menuitem" href="/my-children" onClick={close}>{t("myChildren")}</Link>
                {!admin && <Link role="menuitem" href="/join" onClick={close}>{t("joinSchool")}</Link>}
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
      </div>
    </header>
  );
}
