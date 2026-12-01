/**
 * Public tracked-link hop: `{site}/go/{slug}` → the link's destination.
 *
 * Same shape as `app/q/[id]/route.ts` (left untouched on purpose: printed QR
 * codes depend on it). The Cloud Function at `GET /go/:slug` counts the click
 * and answers with a site-relative Location carrying `?lt={slug}` and UTM; this
 * handler serves the URL on the marketing origin and forwards the incoming query
 * so `?ref=`, `?via=` and ad click ids survive the hop.
 */
import { NextResponse } from "next/server";
import { backendBase, backendUrl } from "@/platform/backend";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const home = new URL("/", req.url);
  try {
    const { slug } = await ctx.params;
    if (!slug) return NextResponse.redirect(home, 302);
    const search = new URL(req.url).search;
    const upstream = await fetch(backendUrl(`/go/${encodeURIComponent(slug)}${search}`), {
      redirect: "manual",
      cache: "no-store",
    });
    const location = upstream.headers.get("location");
    if (!location) return NextResponse.redirect(home, 302);
    return NextResponse.redirect(onOurOrigin(location, req.url), 302);
  } catch {
    // A dead hop lands on the homepage, never an error page.
    return NextResponse.redirect(home, 302);
  }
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
