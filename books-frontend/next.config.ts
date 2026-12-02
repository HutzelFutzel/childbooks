import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Disable Next.js dev overlay indicator and segment explorer to prevent
  // "Could not find module segment-explorer-node.js in React Client Manifest" RSC bundler cache bugs.
  devIndicators: false,
  // Monorepo: pin the file-tracing root to the repo root so Next doesn't guess
  // it from a stray lockfile elsewhere.
  outputFileTracingRoot: path.join(import.meta.dirname, ".."),
  // Tree-shake barrel-exported icon/animation/chart packages so routes only
  // bundle the symbols they actually import.
  experimental: {
    optimizePackageImports: ["lucide-react", "framer-motion", "recharts"],
  },
  // The heavy editor (Konva, pdf-lib, html-to-image) is mounted client-only via
  // `next/dynamic({ ssr: false })`, so it never runs during SSR.
  eslint: { ignoreDuringBuilds: true },
  // Landing-page illustrations are served from public Firebase Storage download
  // URLs (see functions/src/storage.ts `publicMediaUrl`). Allow next/image to
  // optimize them in prod, and the Storage emulator host in local dev.
  // Legacy URLs, redirected permanently (308) at the routing layer: a page-level
  // `permanentRedirect()` streams a 200 under the root `loading.tsx`, so crawlers
  // would never see the redirect status. Query strings carry over automatically.
  async redirects() {
    return [{ source: "/print-pricing", destination: "/pricing", permanent: true }];
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "firebasestorage.googleapis.com" },
      { protocol: "http", hostname: "127.0.0.1" },
      { protocol: "http", hostname: "localhost" },
    ],
  },
};

export default nextConfig;
