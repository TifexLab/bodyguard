import type { ReactNode } from "react";

// The school pages are client components that read everything from Firebase, so they do not depend on the school id on the server.
// Returning no pre-built ids lets Next render each page once on its first visit and then serve it from the CDN cache,
// instead of running a serverless function (far from the user) on every open.
export function generateStaticParams() {
  return [];
}

export default function SchoolLayout({ children }: { children: ReactNode }) {
  return children;
}
