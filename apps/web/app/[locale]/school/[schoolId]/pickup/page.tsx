"use client";

import { useParams } from "next/navigation";
import { BackLink } from "@/components/BackLink";
import { PickupPanel } from "@/components/PickupPanel";

/** Pickup for one school (the same panel as on the home page). */
export default function PickupPage() {
  const { schoolId } = useParams<{ schoolId: string }>();
  return (
    <main className="wide narrow">
      <BackLink href={`/school/${schoolId}`} />
      <PickupPanel schoolId={schoolId} />
    </main>
  );
}
