import { FieldValue, getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import { EMAIL_RE, STAFF_ADMIN_ROLES, str } from "./common";
import { limit } from "./limits";
import { RESEND_API_KEY, sendMail } from "./mail";

const TZ = "Europe/Bratislava";
const MAX_ROWS = 3000;
const MAX_DAYS = 366;
const DUTY_GAP_MS = 10 * 60_000; // a heartbeat gap longer than this starts a new duty session
const DUTY_GRACE_MS = 6 * 60_000; // the duty lasts this long after the last heartbeat
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

type Lang = "sk" | "en" | "uk";
const lang = (v: unknown): Lang => (v === "en" || v === "uk" ? v : "sk");

// ---------------------------------------------------------------------------------------------------------------
// Time helpers: report periods are whole local days in Europe/Bratislava (also across the daylight saving change).
// ---------------------------------------------------------------------------------------------------------------
function offsetMs(utcMs: number): number {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(utcMs));
  const n = (k: string) => Number(p.find((x) => x.type === k)!.value);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - Math.floor(utcMs / 1000) * 1000;
}

/** Start (UTC ms) of the local day `YYYY-MM-DD` in Europe/Bratislava. */
export function dayStartMs(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const naive = Date.UTC(y, m - 1, d);
  let ms = naive - offsetMs(naive);
  ms = naive - offsetMs(ms);
  return ms;
}

export const addDays = (day: string, n: number) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10) + n)).toISOString().slice(0, 10);
export const localDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const fmtDateTime = (ms: number | null) => (ms ? new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, dateStyle: "short", timeStyle: "short" }).format(new Date(ms)) : "");

// ---------------------------------------------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------------------------------------------
export type ReportRow = {
  id: string; requestedAtMs: number; childName: string; className: string; relation: string; requesterName: string; advance: boolean; status: string;
  scannedAtMs: number | null; scannedBy: string; dutyNames: string[];
  sentAtMs: number | null; sentBy: string; sentViaChip: boolean;
  handedAtMs: number | null; handedBy: string; handedViaChip: boolean; teacherUnconfirmed: boolean;
  receivedAtMs: number | null;
};

const ms = (v: unknown): number | null => (v instanceof Timestamp ? v.toMillis() : null);

async function nameLookup(db: Firestore, schoolId: string, ids: Set<string>) {
  const names = new Map<string, string>();
  const users = [...ids].filter((i) => !i.startsWith("reader:"));
  const readers = [...ids].filter((i) => i.startsWith("reader:")).map((i) => i.slice(7));
  for (let i = 0; i < users.length; i += 300) {
    const snaps = await db.getAll(...users.slice(i, i + 300).map((u) => db.doc(`schools/${schoolId}/members/${u}`)));
    for (const s of snaps) if (s.exists) names.set(s.id, `${s.get("firstName") ?? ""} ${s.get("lastName") ?? ""}`.trim() || String(s.get("email") ?? ""));
  }
  for (let i = 0; i < readers.length; i += 300) {
    const snaps = await db.getAll(...readers.slice(i, i + 300).map((r) => db.doc(`schools/${schoolId}/readers/${r}`)));
    for (const s of snaps) if (s.exists) names.set(`reader:${s.id}`, String(s.get("name") ?? "reader"));
  }
  return names;
}

/**
 * All pickup requests whose request time falls in [fromMs, toMs): who asked, who scanned, who was on duty in the class,
 * who sent the child to the cloakroom, who handed it over at the gate and whether the parent confirmed. `classIds` limits the classes (null = all).
 */
export async function buildReport(db: Firestore, schoolId: string, fromMs: number, toMs: number, classIds: string[] | null) {
  const snap = await db.collection(`schools/${schoolId}/pickupRequests`)
    .where("requestedAt", ">=", Timestamp.fromMillis(fromMs)).where("requestedAt", "<", Timestamp.fromMillis(toMs))
    .orderBy("requestedAt").limit(MAX_ROWS + 1).get();
  let docs = snap.docs;
  if (classIds) docs = docs.filter((d) => classIds.includes(d.get("classId")));
  const truncated = docs.length > MAX_ROWS;
  docs = docs.slice(0, MAX_ROWS);

  const duty = await db.collection(`schools/${schoolId}/dutyLog`).where("lastSeenAt", ">=", Timestamp.fromMillis(fromMs - DUTY_GRACE_MS)).get();
  const sessions = duty.docs.map((d) => ({ classId: String(d.get("classId")), name: String(d.get("name") ?? ""), from: ms(d.get("startedAt")) ?? 0, to: (ms(d.get("lastSeenAt")) ?? 0) + DUTY_GRACE_MS }));

  const ids = new Set<string>();
  for (const d of docs) for (const f of ["scannedBy", "sentToLockerBy", "handedOverBy"]) { const v = d.get(f); if (typeof v === "string" && v) ids.add(v); }
  const names = await nameLookup(db, schoolId, ids);
  const who = (v: unknown, requester: unknown) => (typeof v !== "string" || !v || v === requester ? "" : names.get(v) || "?");

  const rows: ReportRow[] = docs.map((d) => {
    const at = ms(d.get("scannedAt")) ?? ms(d.get("requestedAt")) ?? 0;
    const classId = String(d.get("classId"));
    const onDuty = [...new Set(sessions.filter((s) => s.classId === classId && s.from <= at && at <= s.to).map((s) => s.name).filter(Boolean))];
    return {
      id: d.id, requestedAtMs: ms(d.get("requestedAt")) ?? 0, childName: String(d.get("childName") ?? ""), className: String(d.get("className") ?? ""),
      relation: String(d.get("relation") ?? ""), requesterName: String(d.get("requesterName") ?? ""), advance: d.get("advance") === true, status: String(d.get("status") ?? ""),
      scannedAtMs: ms(d.get("scannedAt")), scannedBy: who(d.get("scannedBy"), d.get("requestedBy")), dutyNames: onDuty,
      sentAtMs: ms(d.get("sentToLockerAt")), sentBy: who(d.get("sentToLockerBy"), null), sentViaChip: d.get("viaChip") === true && !!d.get("sentToLockerAt"),
      handedAtMs: ms(d.get("handedOverAt")), handedBy: who(d.get("handedOverBy"), null), handedViaChip: d.get("viaChip") === true && !!d.get("handedOverAt"),
      teacherUnconfirmed: d.get("teacherUnconfirmed") === true, receivedAtMs: ms(d.get("receivedConfirmedAt")),
    };
  });
  return { rows, truncated };
}

/** The same scope rules as the pickup records: leadership sees everything, a teacher or class tablet only its own classes. */
async function reportScope(db: Firestore, req: CallableRequest, schoolId: string): Promise<string[] | null> {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  if (req.auth.token.admin === true) return null;
  const m = await db.doc(`schools/${schoolId}/members/${req.auth.uid}`).get();
  const d = m.data();
  if (!m.exists || d?.status !== "active") throw new HttpsError("permission-denied", "Not allowed.");
  if (STAFF_ADMIN_ROLES.includes(d.role)) return null;
  if ((d.role === "teacher" || d.role === "classroom") && Array.isArray(d.classIds) && d.classIds.length > 0) return d.classIds as string[];
  throw new HttpsError("permission-denied", "Not allowed.");
}

function period(data: Record<string, unknown> | undefined) {
  const from = str(data?.from, "from", 10, 10), to = str(data?.to, "to", 10, 10);
  if (!DAY_RE.test(from) || !DAY_RE.test(to) || to < from) throw new HttpsError("invalid-argument", "Invalid period.");
  const days = (Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8)) - Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8))) / 86_400_000 + 1;
  if (days > MAX_DAYS) throw new HttpsError("invalid-argument", "The period is too long.");
  return { from, to, fromMs: dayStartMs(from), toMs: dayStartMs(addDays(to, 1)) };
}

/** Pickup report for a period (from/to are local days `YYYY-MM-DD`, both included), optionally for one class. */
export const getPickupReport = onCall(async (req) => {
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const scope = await reportScope(db, req, schoolId);
  await limit(db, "getPickupReport", req.auth!.uid, 30, 60_000);
  const { fromMs, toMs } = period(req.data);
  let classIds = scope;
  if (typeof req.data?.classId === "string" && req.data.classId) {
    const c = req.data.classId as string;
    if (scope && !scope.includes(c)) throw new HttpsError("permission-denied", "Not allowed.");
    classIds = [c];
  }
  return buildReport(db, schoolId, fromMs, toMs, classIds);
});

// ---------------------------------------------------------------------------------------------------------------
// Who is on duty in a class: the class screen reports "on duty" while sound is armed (a heartbeat every few minutes).
// ---------------------------------------------------------------------------------------------------------------
export const recordDuty = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const uid = req.auth.uid;
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  const classIds: unknown = req.data?.classIds;
  if (!Array.isArray(classIds) || classIds.length === 0 || classIds.length > 30 || classIds.some((c) => typeof c !== "string" || !c || c.includes("/"))) throw new HttpsError("invalid-argument", "Invalid classes.");
  await limit(db, "recordDuty", uid, 40, 60_000);
  const m = (await db.doc(`schools/${schoolId}/members/${uid}`).get()).data();
  if (!m || m.status !== "active" || !["teacher", "classroom"].includes(m.role)) throw new HttpsError("permission-denied", "Not allowed.");
  const own = Array.isArray(m.classIds) ? (m.classIds as string[]) : [];
  const wanted = (classIds as string[]).filter((c) => own.includes(c));
  if (wanted.length === 0) throw new HttpsError("permission-denied", "Not allowed.");
  const name = `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim() || String(m.email ?? "");
  const now = Date.now();
  for (const classId of wanted) {
    // "dutyCurrent" points at the open session of this person in this class, so no query (and no index) is needed.
    const curRef = db.doc(`schools/${schoolId}/dutyCurrent/${classId}_${uid}`);
    const cur = (await curRef.get()).data();
    const batch = db.batch();
    if (cur && typeof cur.logId === "string" && now - Number(cur.lastSeenAtMs) < DUTY_GAP_MS) {
      batch.update(db.doc(`schools/${schoolId}/dutyLog/${cur.logId}`), { lastSeenAt: Timestamp.fromMillis(now), name });
      batch.update(curRef, { lastSeenAtMs: now });
    } else {
      const logId = `${classId}_${uid}_${String(now).padStart(13, "0")}`;
      batch.set(db.doc(`schools/${schoolId}/dutyLog/${logId}`), { classId, uid, name, startedAt: Timestamp.fromMillis(now), lastSeenAt: Timestamp.fromMillis(now) });
      batch.set(curRef, { logId, lastSeenAtMs: now });
    }
    await batch.commit();
  }
  return { ok: true };
});

// ---------------------------------------------------------------------------------------------------------------
// Weekly report by e-mail: settings, "send now", and the Monday morning schedule.
// ---------------------------------------------------------------------------------------------------------------
async function assertLeadership(db: Firestore, req: CallableRequest, schoolId: string) {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  if (req.auth.token.admin === true) return;
  const m = (await db.doc(`schools/${schoolId}/members/${req.auth.uid}`).get()).data();
  if (!m || m.status !== "active" || !STAFF_ADMIN_ROLES.includes(m.role)) throw new HttpsError("permission-denied", "Not allowed.");
}

const settingsRef = (db: Firestore, schoolId: string) => db.doc(`schools/${schoolId}/reportSettings/weekly`);

export const saveReportSettings = onCall(async (req) => {
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  await assertLeadership(db, req, schoolId);
  await limit(db, "saveReportSettings", req.auth!.uid, 30, 60_000);
  const enabled = req.data?.enabled === true;
  const raw: unknown = req.data?.recipients;
  if (!Array.isArray(raw) || raw.length > 5) throw new HttpsError("invalid-argument", "Up to 5 recipients.");
  const recipients = [...new Set(raw.map((r) => String(r).trim().toLowerCase()).filter(Boolean))];
  if (recipients.some((r) => r.length > 254 || !EMAIL_RE.test(r))) throw new HttpsError("invalid-argument", "Invalid e-mail address.");
  if (enabled && recipients.length === 0) throw new HttpsError("invalid-argument", "Add a recipient first.");
  await settingsRef(db, schoolId).set({ enabled, recipients, lang: lang(req.data?.lang), updatedAt: FieldValue.serverTimestamp(), updatedBy: req.auth!.uid }, { merge: true });
  return { enabled, recipients };
});

const COPY: Record<Lang, {
  subject: (school: string, from: string, to: string) => string; intro: (school: string, from: string, to: string) => string;
  total: string; handed: string; open: string; teacherMissing: string; parentMissing: string; attention: string; none: string; csvNote: string; footer: string;
  cols: string[]; chip: string; advance: string; yes: string; no: string; status: Record<string, string>;
}> = {
  sk: {
    subject: (s, f, t) => `KidGate: report vyzdvihnutí ${f} až ${t} (${s})`, intro: (s, f, t) => `Týždenný report vyzdvihovania detí, ${s}, ${f} až ${t}.`,
    total: "Žiadostí spolu", handed: "Dieťa odovzdané na vrátnici", open: "Nedokončené (zrušené, expirované, nevyzdvihnuté)", teacherMissing: "Odovzdané bez potvrdenia učiteľa", parentMissing: "Rodič nepotvrdil prevzatie",
    attention: "Na kontrolu: odovzdané bez potvrdenia učiteľa", none: "V tomto období nie sú žiadne žiadosti.", csvNote: "Celý zoznam je v prílohe (CSV, otvorí sa v Exceli).", footer: "Tento e-mail posiela aplikácia KidGate. Nastavenie je v Administrácii školy, v časti Reporty.",
    cols: ["Čas žiadosti", "Dieťa", "Trieda", "Žiadal", "Vzťah", "Vopred", "Stav", "Sken QR", "Služba v triede", "Do šatne (čas)", "Do šatne (kto)", "Odovzdané na vrátnici (čas)", "Odovzdané na vrátnici (kto)", "Bez potvrdenia učiteľa", "Prevzatie potvrdil rodič"],
    chip: "čip", advance: "vopred", yes: "áno", no: "nie",
    status: { created: "QR nepoužitý", scanned: "Čaká na učiteľa", sent_to_locker: "V šatni", handed_over: "Odovzdané", cancelled: "Zrušené" },
  },
  en: {
    subject: (s, f, t) => `KidGate: pickup report ${f} to ${t} (${s})`, intro: (s, f, t) => `Weekly child pickup report, ${s}, ${f} to ${t}.`,
    total: "Requests in total", handed: "Child handed over at the gate", open: "Not completed (cancelled, expired, not collected)", teacherMissing: "Handed over without the teacher's confirmation", parentMissing: "Parent did not confirm receipt",
    attention: "To check: handed over without the teacher's confirmation", none: "There are no requests in this period.", csvNote: "The full list is attached (CSV, opens in Excel).", footer: "This e-mail is sent by KidGate. You can change the setting in the school's Administration, under Reports.",
    cols: ["Request time", "Child", "Class", "Requested by", "Relation", "In advance", "Status", "QR scan", "On duty in class", "To cloakroom (time)", "To cloakroom (by)", "Handed over at gate (time)", "Handed over at gate (by)", "No teacher confirmation", "Receipt confirmed by parent"],
    chip: "chip", advance: "in advance", yes: "yes", no: "no",
    status: { created: "QR not used", scanned: "Waiting for teacher", sent_to_locker: "In the cloakroom", handed_over: "Handed over", cancelled: "Cancelled" },
  },
  uk: {
    subject: (s, f, t) => `KidGate: звіт про забирання дітей ${f} – ${t} (${s})`, intro: (s, f, t) => `Тижневий звіт про забирання дітей, ${s}, ${f} – ${t}.`,
    total: "Усього запитів", handed: "Дитину передано на прохідній", open: "Не завершено (скасовано, прострочено, не забрано)", teacherMissing: "Передано без підтвердження вчителя", parentMissing: "Батьки не підтвердили отримання",
    attention: "Для перевірки: передано без підтвердження вчителя", none: "За цей період запитів немає.", csvNote: "Повний список у вкладенні (CSV, відкривається в Excel).", footer: "Цей лист надсилає KidGate. Налаштування — в Адмініструванні школи, розділ «Звіти».",
    cols: ["Час запиту", "Дитина", "Клас", "Хто запитав", "Родинний зв'язок", "Заздалегідь", "Статус", "Скан QR", "Черговий у класі", "До роздягальні (час)", "До роздягальні (хто)", "Передано на прохідній (час)", "Передано на прохідній (хто)", "Без підтвердження вчителя", "Отримання підтвердили батьки"],
    chip: "чіп", advance: "заздалегідь", yes: "так", no: "ні",
    status: { created: "QR не використано", scanned: "Чекає вчителя", sent_to_locker: "У роздягальні", handed_over: "Передано", cancelled: "Скасовано" },
  },
};

const csvCell = (v: string) => (/[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** CSV that Excel opens correctly with a Slovak locale: UTF-8 with a byte order mark and ";" as the separator. */
export function reportCsv(rows: ReportRow[], l: Lang) {
  const c = COPY[l];
  const rel = (r: string) => r;
  const lines = [c.cols.map(csvCell).join(";")];
  for (const r of rows) {
    lines.push([
      fmtDateTime(r.requestedAtMs), r.childName, r.className, r.requesterName, rel(r.relation), r.advance ? c.advance : "", c.status[r.status] ?? r.status,
      fmtDateTime(r.scannedAtMs), r.dutyNames.join(", "),
      fmtDateTime(r.sentAtMs), r.sentBy + (r.sentViaChip ? ` (${c.chip})` : ""),
      fmtDateTime(r.handedAtMs), r.handedBy + (r.handedViaChip ? ` (${c.chip})` : ""),
      r.handedAtMs ? (r.teacherUnconfirmed ? c.yes : c.no) : "", r.handedAtMs ? (r.receivedAtMs ? fmtDateTime(r.receivedAtMs) : c.no) : "",
    ].map(csvCell).join(";"));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function reportMail(school: string, from: string, to: string, rows: ReportRow[], truncated: boolean, l: Lang) {
  const c = COPY[l];
  const handed = rows.filter((r) => r.status === "handed_over");
  const open = rows.filter((r) => r.status === "created" || r.status === "cancelled" || r.status === "scanned" || r.status === "sent_to_locker");
  const teacherMissing = handed.filter((r) => r.teacherUnconfirmed);
  const parentMissing = handed.filter((r) => !r.receivedAtMs);
  const stats: [string, number][] = [[c.total, rows.length], [c.handed, handed.length], [c.open, open.length], [c.teacherMissing, teacherMissing.length], [c.parentMissing, parentMissing.length]];
  const list = teacherMissing.slice(0, 20).map((r) => `<li>${esc(fmtDateTime(r.handedAtMs))} · ${esc(r.childName)} (${esc(r.className)})</li>`).join("");
  const html = `<!doctype html><html lang="${l}"><body style="margin:0;background:#0b0f0d;font-family:Arial,Helvetica,sans-serif;color:#e8efe9">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:560px;background:#141a17;border-radius:14px;padding:28px">
<tr><td style="font-size:20px;font-weight:700;color:#3ddc84;padding-bottom:12px">KidGate</td></tr>
<tr><td style="font-size:15px;line-height:1.5;padding-bottom:14px">${esc(c.intro(school, from, to))}</td></tr>
<tr><td><table role="presentation" width="100%" cellpadding="6" style="font-size:14px">${stats.map(([k, v]) => `<tr><td style="border-bottom:1px solid #26302b">${esc(k)}</td><td align="right" style="border-bottom:1px solid #26302b;font-weight:700">${v}</td></tr>`).join("")}</table></td></tr>
${list ? `<tr><td style="font-size:14px;padding-top:16px"><strong>${esc(c.attention)}</strong><ul style="margin:6px 0 0 18px;padding:0">${list}</ul></td></tr>` : ""}
<tr><td style="font-size:13px;color:#9aa8a0;padding-top:16px">${esc(c.csvNote)}${truncated ? " (max. " + MAX_ROWS + ")" : ""}</td></tr>
<tr><td style="font-size:12px;color:#9aa8a0;padding-top:14px">${esc(c.footer)}</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${c.intro(school, from, to)}\n\n${stats.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${c.csvNote}\n\n${c.footer}\n`;
  return { subject: c.subject(school, from, to), html, text, attachments: [{ filename: `kidgate-report-${from}-${to}.csv`, content: Buffer.from(reportCsv(rows, l), "utf8").toString("base64") }] };
}

async function sendSchoolReport(db: Firestore, schoolId: string, from: string, to: string) {
  const s = (await settingsRef(db, schoolId).get()).data();
  const recipients: string[] = Array.isArray(s?.recipients) ? s!.recipients : [];
  if (recipients.length === 0) return { sent: 0, rows: 0 };
  const school = String((await db.doc(`schools/${schoolId}`).get()).get("name") ?? "");
  const { rows, truncated } = await buildReport(db, schoolId, dayStartMs(from), dayStartMs(addDays(to, 1)), null);
  if (rows.length === 0) return { sent: 0, rows: 0 };
  const mail = reportMail(school, from, to, rows, truncated, lang(s?.lang));
  let sent = 0;
  for (const r of recipients) {
    try { await sendMail(r, mail); sent++; } catch (err) { console.error("report mail failed", schoolId, (err as Error).message); }
  }
  return { sent, rows: rows.length };
}

/** Sends the report of the last 7 days to the saved recipients right away (to check what the weekly mail looks like). */
export const sendReportNow = onCall({ secrets: [RESEND_API_KEY] }, async (req) => {
  const db = getFirestore();
  const schoolId = str(req.data?.schoolId, "schoolId", 1, 128);
  await assertLeadership(db, req, schoolId);
  await limit(db, "sendReportNow", req.auth!.uid, 5, 3_600_000);
  const today = localDay(Date.now());
  const r = await sendSchoolReport(db, schoolId, addDays(today, -6), today);
  if (r.rows === 0) throw new HttpsError("failed-precondition", "There are no requests in the last 7 days.");
  if (r.sent === 0) throw new HttpsError("failed-precondition", "Nothing was sent: add a recipient and save first.");
  return r;
});

/** Monday morning: the report of the previous calendar week (Monday to Sunday) for every school that switched it on. */
export const weeklyReports = onSchedule({ schedule: "0 6 * * 1", timeZone: TZ, region: "europe-west1", secrets: [RESEND_API_KEY], timeoutSeconds: 540 }, async () => {
  const db = getFirestore();
  const today = localDay(Date.now());
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  const monday = addDays(today, -((dow + 6) % 7));
  const from = addDays(monday, -7), to = addDays(monday, -1);
  const schools = await db.collection("schools").select().get();
  for (const sc of schools.docs) {
    const ref = settingsRef(db, sc.id);
    const s = (await ref.get()).data();
    if (!s || s.enabled !== true || s.lastWeek === from) continue;
    try {
      await sendSchoolReport(db, sc.id, from, to);
      await ref.update({ lastWeek: from, lastSentAt: FieldValue.serverTimestamp() });
    } catch (err) { console.error("weekly report failed", sc.id, (err as Error).message); }
  }
});
