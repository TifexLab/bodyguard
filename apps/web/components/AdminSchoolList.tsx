"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { collection, onSnapshot, orderBy, query } from "firebase/firestore";
import { db } from "@/firebase/client";
import { Link, useRouter } from "@/i18n/navigation";

type School = { id: string; name: string };

/** Lower-case and strip diacritics so "gemer" finds "ZŠ Gemerská". */
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Admin overview: all schools in one box with a search field that suggests matches while typing. */
export function AdminSchoolList() {
  const t = useTranslations("AdminHome");
  const router = useRouter();
  const [schools, setSchools] = useState<School[] | null>(null);
  const [q, setQ] = useState("");
  const [focus, setFocus] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(
    () =>
      onSnapshot(
        query(collection(db, "schools"), orderBy("createdAt", "desc")),
        (s) => setSchools(s.docs.map((d) => ({ id: d.id, name: String(d.get("name") ?? "") }))),
        () => setSchools([]),
      ),
    [],
  );

  const matches = useMemo(() => {
    const n = norm(q.trim());
    const list = (schools ?? []).slice().sort((a, b) => a.name.localeCompare(b.name, "sk"));
    return n ? list.filter((s) => norm(s.name).includes(n)) : list;
  }, [schools, q]);
  const suggestions = q.trim() ? matches.slice(0, 6) : [];

  function highlight(name: string) {
    const n = norm(q.trim());
    const i = n ? norm(name).indexOf(n) : -1;
    if (i < 0) return name;
    // NFD stripping keeps the length for Slovak letters, so the same offsets apply to the original name.
    return <>{name.slice(0, i)}<mark>{name.slice(i, i + n.length)}</mark>{name.slice(i + n.length)}</>;
  }

  return (
    <section className="card" aria-labelledby="school-list-title">
      <h2 id="school-list-title">{t("title")}</h2>
      <div className="search">
        <input
          type="search"
          role="combobox"
          aria-expanded={focus && suggestions.length > 0}
          aria-controls="school-suggestions"
          aria-label={t("search")}
          placeholder={t("search")}
          value={q}
          autoComplete="off"
          onChange={(e) => { setQ(e.target.value); setActive(0); }}
          onFocus={() => setFocus(true)}
          onBlur={() => setTimeout(() => setFocus(false), 120)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, suggestions.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === "Enter" && suggestions[active]) { e.preventDefault(); router.push(`/school/${suggestions[active].id}`); }
            else if (e.key === "Escape") setFocus(false);
          }}
        />
        {focus && suggestions.length > 0 && (
          <ul id="school-suggestions" role="listbox" className="suggest">
            {suggestions.map((s, i) => (
              <li key={s.id} role="option" aria-selected={i === active} className={i === active ? "on" : undefined}
                  onMouseDown={() => router.push(`/school/${s.id}`)}>
                {highlight(s.name)}
              </li>
            ))}
          </ul>
        )}
      </div>
      {schools === null ? null : matches.length === 0 ? (
        <p className="muted">{schools.length === 0 ? t("empty") : t("noMatch")}</p>
      ) : (
        <div className="list">
          {matches.map((s) => (
            <Link key={s.id} className="row" href={`/school/${s.id}`}>
              <span>{highlight(s.name)}</span>
              <span className="muted">›</span>
            </Link>
          ))}
        </div>
      )}
      <Link className="btn ghost" href="/admin/schools">{t("create")}</Link>
      <Link className="btn ghost" href="/admin/reader">{t("reader")}</Link>
    </section>
  );
}
