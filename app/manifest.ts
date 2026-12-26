import type { MetadataRoute } from "next"

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "ENT Clinic",
    short_name: "ENT Clinic",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icon.png?v=2", sizes: "512x512", type: "image/png" },
      { src: "/icon-192.png?v=2", sizes: "192x192", type: "image/png" },
    ],
  }
}
