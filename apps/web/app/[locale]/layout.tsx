import type { ReactNode } from "react";
import type { Viewport } from "next";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { routing } from "@/i18n/routing";
import { AuthProvider } from "@/components/AuthProvider";
import { AppHeader } from "@/components/AppHeader";
import { LegalFooter } from "@/components/LegalFooter";
import "../globals.css";

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#050606" };

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return (
    <html lang={locale}>
      <head>
        {/* Open the connections to Firebase early, before the first request needs them. */}
        <link rel="preconnect" href="https://firestore.googleapis.com" crossOrigin="" />
        <link rel="preconnect" href="https://identitytoolkit.googleapis.com" crossOrigin="" />
        <link rel="preconnect" href={`https://europe-west1-${process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "bodyguard-5a327"}.cloudfunctions.net`} crossOrigin="" />
        <link rel="dns-prefetch" href="https://securetoken.googleapis.com" />
      </head>
      <body>
        <NextIntlClientProvider>
          <AuthProvider><AppHeader />{children}</AuthProvider>
          <LegalFooter />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
