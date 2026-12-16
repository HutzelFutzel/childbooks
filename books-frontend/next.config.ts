import type { NextConfig } from "next";
import path from "node:path";
import { execSync } from "node:child_process";

/**
 * A short, stable id for this build, so a logged error can be tied to the
 * deploy that produced it (an admin asking "is this one bad rollout or a
 * steady background rate?"). The commit App Hosting is building from — it
 * always builds from a real git checkout, so this should never fall through
 * to the timestamp fallback in production.
 */
function computeBuildId(): string {
  try {
    return execSync("git rev-parse --short=12 HEAD", {
      cwd: import.meta.dirname,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return `local-${Date.now()}`;
  }
}

const BUILD_ID = computeBuildId();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  generateBuildId: async () => BUILD_ID,
  // Inlined into both server and client bundles; read back in
  // `platform/clientLogger.ts` and `instrumentation.ts` so every log entry
  // says which build produced it.
  env: {
    NEXT_PUBLIC_BUILD_ID: BUILD_ID,
  },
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
  // Don't gzip in `next start`: App Hosting's Google front end compresses for
  // us. Next's own gzip streams without a Content-Length, so when an instance
  // stopped mid-response (scale-to-zero, a rollout) the CDN could not tell the
  // body was cut short and cached it — under `immutable`, for a year. Chrome
  // then got truncated JS chunks (ERR_CONTENT_DECODING_FAILED) and the whole
  // app failed to load. Uncompressed static files carry a Content-Length.
  compress: false,
  // Salt the content hashes so every chunk gets a new URL, out from under the
  // truncated copies the CDN cached on 2026-12-03. Change it again to escape a
  // poisoned CDN cache in future; it changes nothing else.
  webpack(config) {
    config.output.hashSalt = "cdn-2026-12-03";
    return config;
  },
  // Landing-page illustrations are served from public Firebase Storage download
  // URLs (see functions/src/storage.ts `publicMediaUrl`). Allow next/image to
  // optimize them in prod, and the Storage emulator host in local dev.
  // Legacy URLs, redirected permanently (308) at the routing layer: a page-level
  // `permanentRedirect()` streams a 200 under the root `loading.tsx`, so crawlers
  // would never see the redirect status. Query strings carry over automatically.
  async redirects() {
    return [{ source: "/print-pricing", destination: "/pricing", permanent: true }];
  },
  // Firebase's sign-in helper pages, served from our own origin. Google's
  // redirect sign-in (the fallback when a popup is blocked) only works in
  // Safari and other browsers that partition third-party storage when the
  // auth domain is same-site with the app. Production's
  // NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN is the site's own domain, so all Google
  // sign-in goes through these rewrites; see docs/GOOGLE-SIGN-IN.md.
  async rewrites() {
    const authHost = `https://${process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "childbook-60f89"}.firebaseapp.com`;
    return [
      { source: "/__/auth/:path*", destination: `${authHost}/__/auth/:path*` },
      { source: "/__/firebase/init.json", destination: `${authHost}/__/firebase/init.json` },
      // Each article as clean Markdown for AI assistants (llms.txt links these).
      { source: "/blog/:slug.md", destination: "/blog-md/:slug" },
    ];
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
