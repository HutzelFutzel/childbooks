/**
 * Visitor headers the site's `/go` and `/q` hops pass on to the Cloud Function.
 * Server-only.
 *
 * What the click counter may know about the visitor, all of it sent by the
 * browser or the CDN with every request anyway. The function turns it into
 * per-dimension counts and a daily hash; none of it is stored as sent (see
 * `functions/src/linkClicks.ts`).
 */
export function forwardedVisitorHeaders(req: Request): Record<string, string> {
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
  // Tells the function these are the visitor's headers, not this server's.
  out["x-visitor-forwarded"] = "1";
  return out;
}

