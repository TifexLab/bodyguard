"use client";

import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { BackLink } from "@/components/BackLink";
import { MyChildren } from "@/components/MyChildren";

/** Own children in one school (the same list as under "My children" in the user menu). */
export default function MyChildrenPage() {
  const t = useTranslations("Children");
  const { schoolId } = useParams<{ schoolId: string }>();
  return (
    <main className="wide narrow">
      <BackLink href="/" />
      <h1>{t("titleParent")}</h1>
      <MyChildren schoolId={schoolId} />
    </main>
  );
}
