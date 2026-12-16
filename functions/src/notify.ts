import type { Firestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";

type Item = { childName: string; className: string; classId: string; relation: string; requesterName: string };

const TEXT: Record<string, { title: string; body: (i: Item, who: string) => string; relations: Record<string, string>; outTitle: string; outBody: (child: string) => string }> = {
  sk: {
    title: "Vyzdvihnutie dieťaťa",
    outTitle: "Dieťa prešlo vrátnicou",
    outBody: (c) => `${c} je vonku.`,
    body: (i, who) => `${i.childName} (${i.className}) – vyzdvihuje: ${who} ${i.requesterName}`.trim(),
    relations: { mother: "Matka", father: "Otec", grandmother: "Babka", grandfather: "Dedo", aunt: "Teta", uncle: "Strýko", sibling: "Súrodenec", other: "Iná osoba" },
  },
  en: {
    title: "Child pickup",
    outTitle: "Child passed the gate",
    outBody: (c) => `${c} is outside.`,
    body: (i, who) => `${i.childName} (${i.className}) – picked up by: ${who} ${i.requesterName}`.trim(),
    relations: { mother: "Mother", father: "Father", grandmother: "Grandmother", grandfather: "Grandfather", aunt: "Aunt", uncle: "Uncle", sibling: "Sibling", other: "Other person" },
  },
  uk: {
    title: "Забирання дитини",
    outTitle: "Дитина пройшла через прохідну",
    outBody: (c) => `${c} вже надворі.`,
    body: (i, who) => `${i.childName} (${i.className}) – забирає: ${who} ${i.requesterName}`.trim(),
    relations: { mother: "Мати", father: "Батько", grandmother: "Бабуся", grandfather: "Дідусь", aunt: "Тітка", uncle: "Дядько", sibling: "Брат/сестра", other: "Інша особа" },
  },
};

/**
 * Push to the teachers and assistants of the classes in a scanned batch, on every device where they switched
 * notifications on (each device decides for itself). Data-only messages: the web app's service worker shows them.
 * Returns how many users and devices were targeted; sending is skipped in the emulator and never throws.
 */
export async function notifyClassTeachers(db: Firestore, schoolId: string, items: Item[]) {
  const classIds = [...new Set(items.map((i) => i.classId))];
  const userIds = new Set<string>();
  for (const id of classIds) {
    const c = (await db.doc(`schools/${schoolId}/classes/${id}`).get()).data();
    for (const uid of (c?.teacherIds as string[] | undefined) ?? []) userIds.add(uid);
  }
  const devices: { token: string; locale: string; uid: string; ref: FirebaseFirestore.DocumentReference }[] = [];
  for (const uid of userIds) {
    const snap = await db.collection(`users/${uid}/devices`).where("enabled", "==", true).get();
    for (const d of snap.docs) {
      if (typeof d.data().token === "string" && d.data().token) devices.push({ token: d.data().token, locale: d.data().locale ?? "sk", uid, ref: d.ref });
    }
  }
  const result = { users: userIds.size, devices: devices.length };
  if (devices.length === 0 || process.env.FUNCTIONS_EMULATOR === "true") return result;

  try {
    for (const loc of new Set(devices.map((d) => d.locale))) {
      const tx = TEXT[loc] ?? TEXT.en;
      const group = devices.filter((d) => d.locale === loc);
      const body = items.map((i) => tx.body(i, tx.relations[i.relation] ?? "")).join("\n");
      const res = await getMessaging().sendEachForMulticast({
        tokens: group.map((d) => d.token),
        data: { title: tx.title, body, link: `/${loc}/school/${schoolId}/class`, tag: `pickup-${schoolId}` },
        webpush: { headers: { Urgency: "high", TTL: "300" } },
      });
      // Forget tokens that are no longer valid.
      await Promise.all(res.responses.map((r, i) =>
        !r.success && /registration-token-not-registered|invalid-argument|invalid-registration-token/.test(r.error?.code ?? "")
          ? group[i].ref.delete().catch(() => undefined) : undefined));
    }
  } catch (err) {
    console.error("push failed", err);
  }
  return result;
}

/**
 * Push to the person who asked for the pickup, on every device where they switched notifications on, when the child
 * has passed the gate. Best effort: skipped in the emulator, never throws.
 */
export async function notifyRequester(db: Firestore, schoolId: string, uid: string, childName: string) {
  try {
    const snap = await db.collection(`users/${uid}/devices`).where("enabled", "==", true).get();
    const devices = snap.docs.filter((d) => typeof d.data().token === "string" && d.data().token)
      .map((d) => ({ token: d.data().token as string, locale: (d.data().locale as string) ?? "sk", ref: d.ref }));
    if (devices.length === 0 || process.env.FUNCTIONS_EMULATOR === "true") return { devices: devices.length };
    for (const loc of new Set(devices.map((d) => d.locale))) {
      const tx = TEXT[loc] ?? TEXT.en;
      const group = devices.filter((d) => d.locale === loc);
      const res = await getMessaging().sendEachForMulticast({
        tokens: group.map((d) => d.token),
        data: { title: tx.outTitle, body: tx.outBody(childName), link: `/${loc}`, tag: `handover-${schoolId}` },
        webpush: { headers: { Urgency: "high", TTL: "600" } },
      });
      await Promise.all(res.responses.map((r, i) =>
        !r.success && /registration-token-not-registered|invalid-argument|invalid-registration-token/.test(r.error?.code ?? "")
          ? group[i].ref.delete().catch(() => undefined) : undefined));
    }
    return { devices: devices.length };
  } catch (err) {
    console.error("push failed", err);
    return { devices: 0 };
  }
}
