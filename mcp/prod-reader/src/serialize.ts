/**
 * Turning Firestore data into compact, readable JSON for a model.
 *
 * - Timestamps, references, bytes and geo points become plain values.
 * - Epoch-millisecond fields with a time-ish name gain an ISO twin (`createdAt` →
 *   `createdAt_iso`) so nobody has to convert 1733312345678 in their head.
 * - Very long strings are cut with a marker that says how much was dropped.
 * - The whole result is capped; when it is cut, the result says so.
 */
import { Timestamp, DocumentReference, GeoPoint } from "firebase-admin/firestore";
import { MAX_RESULT_CHARS, MAX_STRING_CHARS } from "./config";

const TIME_KEY = /(^at$|At$|^ts$|_at$|Time$|^time$|^date$|Date$)/;

function looksLikeEpochMs(v: number): boolean {
  // 2015-01-01 .. 2040-01-01
  return Number.isInteger(v) && v > 1_420_070_400_000 && v < 2_208_988_800_000;
}

export function iso(ms: unknown): string | undefined {
  return typeof ms === "number" && looksLikeEpochMs(ms) ? new Date(ms).toISOString() : undefined;
}

export interface CleanOptions {
  maxString?: number;
  /** Drop keys at any depth (e.g. huge blobs you don't need). */
  omitKeys?: string[];
}

export function clean(value: unknown, opts: CleanOptions = {}, depth = 0): unknown {
  const maxString = opts.maxString ?? MAX_STRING_CHARS;
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === "string") {
    if (value.startsWith("data:") && value.length > 200) return `[data URL, ${value.length} chars omitted]`;
    return value.length > maxString ? `${value.slice(0, maxString)}… [+${value.length - maxString} chars]` : value;
  }
  if (typeof value !== "object") return value;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof DocumentReference) return { $ref: value.path };
  if (value instanceof GeoPoint) return { lat: value.latitude, lng: value.longitude };
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return `[bytes, ${value.byteLength}]`;
  if (depth > 40) return "[too deep]";
  if (Array.isArray(value)) return value.map((v) => clean(v, opts, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === undefined || opts.omitKeys?.includes(k)) continue;
    out[k] = clean(v, opts, depth + 1);
    if (typeof v === "number" && TIME_KEY.test(k)) {
      const s = iso(v);
      if (s) out[`${k}_iso`] = s;
    }
  }
  return out;
}

/** MCP text result, capped. */
export function result(payload: unknown, opts: CleanOptions = {}) {
  let text = JSON.stringify(clean(payload, opts), null, 1);
  if (text.length > MAX_RESULT_CHARS) {
    text =
      text.slice(0, MAX_RESULT_CHARS) +
      `\n…[TRUNCATED: result was ${text.length} chars, showing ${MAX_RESULT_CHARS}. Narrow the query (limit, select, fields, since).]`;
  }
  return { content: [{ type: "text" as const, text }] };
}

export function errorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  const hint = /requires an index|FAILED_PRECONDITION/i.test(message)
    ? "\nHint: this query needs a composite index. Drop the orderBy (results are sorted in memory by the project tools) or use a single equality filter."
    : /PERMISSION_DENIED|permission/i.test(message)
      ? "\nHint: the credentials lack read access to this resource. See README → Credentials."
      : "";
  return { isError: true, content: [{ type: "text" as const, text: `Error: ${message}${hint}` }] };
}

/** Pick a dotted path out of an object: get(obj, "config.audience.ageRangeId"). */
export function pick(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split(".").filter(Boolean)) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** One-level outline of a big object: key → type/size, so a model can drill in. */
export function outline(obj: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!obj || typeof obj !== "object") return out;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const size = JSON.stringify(v ?? null).length;
    const kind = Array.isArray(v) ? `array(${v.length})` : v === null ? "null" : typeof v;
    out[k] = kind === "object" || kind.startsWith("array") ? `${kind}, ~${size} chars` : `${kind}: ${String(v).slice(0, 80)}`;
  }
  return out;
}
