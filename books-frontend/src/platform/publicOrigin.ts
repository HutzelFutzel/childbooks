/**
 * The origin a visitor actually reached, for redirects built on the server.
 * Server-only.
 *
 * Behind App Hosting (Cloud Run) a route handler's `req.url` is the container's
 * own address, e.g. `http://localhost:8080/go/x`. A redirect resolved against it
 * sends the visitor to their own machine. The public host arrives in
 * `X-Forwarded-Host` / `Host` instead, so read it from there.
 *
 * Only hosts we serve are trusted, so a spoofed header can never turn a `/go` or
 * `/q` hop into a redirect to someone else's domain; anything else falls back
 * to the canonical site.
 */
/** The live site, matching the SEO config's default `siteUrl`. */
const CANONICAL_ORIGIN = "https://childbook.studio";

export function publicOrigin(req: Request): string {
  const requestUrl = new URL(req.url);
  const host = firstValue(req.headers.get("x-forwarded-host")) ?? firstValue(req.headers.get("host"));
  const proto = firstValue(req.headers.get("x-forwarded-proto"))?.replace(/:$/, "") ?? requestUrl.protocol.slice(0, -1);
  const candidate = host ? safeOrigin(`${proto}://${host}`) : requestUrl.origin;
  if (candidate && isTrustedOrigin(candidate)) return candidate;
  if (process.env.NODE_ENV !== "production" && isLocalHost(requestUrl.hostname)) return requestUrl.origin;
  return CANONICAL_ORIGIN;
}

function isTrustedOrigin(origin: string): boolean {
  const { hostname, protocol } = new URL(origin);
  if (isLocalHost(hostname)) return process.env.NODE_ENV !== "production";
  if (protocol !== "https:") return false;
  const canonical = new URL(CANONICAL_ORIGIN).hostname.replace(/^www\./, "");
  return (
    hostname === canonical ||
    hostname === `www.${canonical}` ||
    hostname.endsWith(".hosted.app") // App Hosting's own default domain
  );
}

function isLocalHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "0.0.0.0" ||
    hostname === "[::1]" ||
    hostname === "::1" ||
    hostname.startsWith("127.")
  );
}

function firstValue(header: string | null): string | undefined {
  const value = header?.split(",")[0]?.trim();
  return value || undefined;
}

function safeOrigin(value: string): string | undefined {
  try {
    return new URL(value).origin;
  } catch {
    return undefined;
  }
}

