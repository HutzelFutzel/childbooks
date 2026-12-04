import { appendFile } from "node:fs/promises";
import { AUDIT_LOG } from "../config";
import { errorResult } from "../serialize";

/** Every tool in this server is a pure read of external, changing data. */
export const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

/**
 * Wrap a tool handler: errors become tool errors (not crashes), and each call is
 * appended to the local audit log when one is configured. The audit log is local
 * on purpose — this server never writes to production, not even to say it read.
 */
export function safe<A, R>(fn: (args: A) => Promise<R>) {
  return async (args: A) => {
    const started = Date.now();
    try {
      const out = await fn(args);
      void audit(args, Date.now() - started, "ok");
      return out;
    } catch (err) {
      void audit(args, Date.now() - started, err instanceof Error ? err.message : String(err));
      return errorResult(err);
    }
  };
}

async function audit(args: unknown, ms: number, status: string) {
  if (!AUDIT_LOG) return;
  try {
    await appendFile(AUDIT_LOG, `${JSON.stringify({ at: new Date().toISOString(), args, ms, status: status.slice(0, 300) })}\n`);
  } catch {
    // Auditing must never break a read.
  }
}
