import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Cache Components desactivado: el panel /admin depende de cookies()
  // por request (sesión Supabase) y el modo clásico de render dinámico
  // es el patrón soportado para auth por request. La landing sigue
  // generándose estática igual que antes.
  cacheComponents: false,
  partialPrefetching: false,
  experimental: {
    agentUpgrade: "security",
  },
  // pdfkit usa dependencias Node (fontkit, streams) que no deben
  // ser bundleadas por Turbopack en los route handlers.
  serverExternalPackages: ['pdfkit'],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
