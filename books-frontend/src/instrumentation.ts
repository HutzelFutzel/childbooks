/**
 * Server-side counterpart to `platform/clientLogger.ts`'s browser error
 * listeners. Next calls `onRequestError` for a request that failed on the
 * server — a thrown Server Component, a route handler, middleware — even when
 * nothing below the root layout caught it in time to log it the normal way.
 * Without this, those failures were invisible: nothing in `systemLogs` at all.
 *
 * Kept deliberately light: no Firebase, no shared app state. It posts to the
 * same `/logs` endpoint the browser uses (open to anonymous callers), so it
 * reuses that endpoint's validation, rate limiting and retention — no new
 * storage path to maintain.
 */
import { extractErrorDetail, sanitizeLogContext } from "./core/logging/types";

// Required export: Next calls this once per server instance at boot. Nothing
// to initialize here, but the file is only loaded if it exports `register`.
export async function register(): Promise<void> {}

interface RequestErrorRequest {
  path?: string;
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
}

interface RequestErrorContext {
  routerKind?: string;
  routePath?: string;
  routeType?: string;
  renderSource?: string;
  revalidateReason?: string;
}

export async function onRequestError(
  error: unknown,
  request: RequestErrorRequest,
  context: RequestErrorContext,
): Promise<void> {
  try {
    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL?.replace(/\/$/, "");
    if (!backendUrl) return;

    const errorDetail = extractErrorDetail(error);
    const entry = {
      severity: "error" as const,
      domain: "system" as const,
      event: "ssr.request_error",
      message: errorDetail?.message || "Server-side render failed",
      error: errorDetail,
      context: sanitizeLogContext({
        ssr: true,
        path: request.path,
        method: request.method,
        routerKind: context.routerKind,
        routePath: context.routePath,
        routeType: context.routeType,
        renderSource: context.renderSource,
        revalidateReason: context.revalidateReason,
        buildId: process.env.NEXT_PUBLIC_BUILD_ID,
      }),
    };

    await fetch(`${backendUrl}/logs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entries: [entry] }),
      // Never let a reporting call hang a request that's already failing.
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // Best-effort only; never throw from an error-reporting hook.
  }
}
