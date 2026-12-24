import type { MetadataRoute } from "next";

/** PWA manifest: installable app with the KidGate icon. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "KidGate",
    short_name: "KidGate",
    description: "Safe pickup of children from school and kindergarten.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#050606",
    theme_color: "#050606",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
