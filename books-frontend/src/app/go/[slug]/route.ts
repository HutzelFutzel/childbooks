/**
 * Public tracked-link hop: `{site}/go/{slug}` → the link's destination.
 *
 * Same shape as `app/q/[id]/route.ts` (left untouched on purpose: printed QR
 * codes depend on it). The Cloud Function at `GET /go/:slug` counts the click
 * and answers with a site-relative Location carrying `?lt={slug}` and UTM; this
 * handler serves the URL on the marketing origin and forwards the incoming query
 * so `?ref=`, `?via=` and ad click ids survive the hop.
 *
 * It also forwards the visitor's user agent, so the function can skip counting
 * bots and link-preview fetches, and marks every answer `no-store`: a redirect
 * cached by a CDN or browser is a click nobody counts.
 */
import { NextResponse } from "next/server";
import { backendBase, backendUrl } from "@/platform/backend";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return uncached(await resolve(req, ctx));
}

async function resolve(req: Request, ctx: { params: Promise<{ slug: string }> }): Promise<URL> {
  const home = new URL("/", req.url);
  try {
    const { slug } = await ctx.params;
    if (!slug) return home;
    const search = new URL(req.url).search;
    const upstream = await fetch(backendUrl(`/go/${encodeURIComponent(slug)}${search}`), {
      redirect: "manual",
      cache: "no-store",
      headers: forwardedHeaders(req),
    });
    const location = upstream.headers.get("location");
    if (!location) return home;
    return onOurOrigin(location, req.url);
  } catch {
    // A dead hop lands on the homepage, never an error page.
    return home;
  }
}

/**
 * What the click counter may know about the visitor, all of it sent by the
 * browser or the CDN with every request anyway. The function turns it into
 * per-dimension counts and a daily hash; none of it is stored as sent (see
 * `functions/src/linkClicks.ts`).
 */
function forwardedHeaders(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  const copy = (from: string, to = from) => {
    const value = req.headers.get(from);
    if (value) out[to] = value.slice(0, 1000);
  };
  copy("user-agent");
  copy("accept-language");
  // `Referer` on a request to the function would be our own site; send the
  // visitor's under a name of its own.
  copy("referer", "x-visitor-referer");
  copy("x-vercel-ip-country", "x-visitor-country");
  copy("cf-ipcountry", "x-visitor-country");
  // Client address for the daily hash only. Express (`trust proxy`) reads the
  // leftmost entry as the visitor.
  copy("x-forwarded-for");
  return out;
}

function uncached(target: URL): NextResponse {
  const res = NextResponse.redirect(target, 302);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

/**
 * The function only ever answers with a site-relative path, so anything that
 * resolves off this origin (including the Functions host, which Express may
 * absolutize against) is pinned back onto it. A link can never send a visitor
 * to another domain.
 */
function onOurOrigin(location: string, requestUrl: string): URL {
  const origin = new URL(requestUrl).origin;
  const target = new URL(location, requestUrl);
  if (target.origin === origin) return target;
  try {
    if (target.host !== new URL(backendBase()).host) return new URL("/", origin);
  } catch {
    return new URL("/", origin);
  }
  return new URL(`${target.pathname}${target.search}${target.hash}`, origin);
}
