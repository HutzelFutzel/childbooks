/**
 * Firestore REST value codec for the develop-only "Pull from production" sync.
 *
 * Production is read over the Firestore REST API (see prodReader.ts), which
 * returns typed values (`{ timestampValue: "…" }`, `{ mapValue: { fields } }`).
 * This module turns those into the values the Admin SDK writes, and back again,
 * so that:
 *
 *   - a pulled doc is written to the emulator with the same types it has in
 *     production (Timestamps stay Timestamps, references stay references);
 *   - the local docs a pull overwrites can be saved to a JSON backup file and
 *     restored without losing a type;
 *   - a production doc and its local copy can be compared for the preview.
 *
 * Pure apart from the Admin SDK value classes it constructs.
 */
import { DocumentReference, GeoPoint, Timestamp, type Firestore } from "firebase-admin/firestore";

/** A Firestore REST `Value` (https://firebase.google.com/docs/firestore/reference/rest/v1/Value). */
export type RestValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number | string }
  | { timestampValue: string }
  | { stringValue: string }
  | { bytesValue: string }
  | { referenceValue: string }
  | { geoPointValue: { latitude?: number; longitude?: number } }
  | { arrayValue: { values?: RestValue[] } }
  | { mapValue: { fields?: Record<string, RestValue> } };

export type RestFields = Record<string, RestValue>;

/** `projects/{p}/databases/(default)/documents/a/b` → `a/b`. */
export function docPathFromName(name: string): string {
  const marker = "/documents/";
  const at = name.indexOf(marker);
  if (at < 0) throw new Error(`Not a Firestore document name: ${name}`);
  return name.slice(at + marker.length);
}

function parseTimestamp(text: string): Timestamp {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/.exec(text);
  if (!m) throw new Error(`Unexpected timestamp format: ${text}`);
  const seconds = Date.parse(`${m[1]}Z`) / 1000;
  const nanos = Number((m[2] ?? "").padEnd(9, "0"));
  return new Timestamp(seconds, nanos);
}

function formatTimestamp(ts: Timestamp): string {
  const base = new Date(ts.seconds * 1000).toISOString().slice(0, 19);
  return `${base}.${String(ts.nanoseconds).padStart(9, "0")}Z`;
}

function parseDouble(v: number | string): number {
  if (typeof v === "number") return v;
  if (v === "NaN") return Number.NaN;
  if (v === "Infinity") return Number.POSITIVE_INFINITY;
  if (v === "-Infinity") return Number.NEGATIVE_INFINITY;
  return Number(v);
}

/**
 * REST value → Admin SDK value. `db` builds references, and must be the
 * database the value is written to (the emulator), so a reference keeps
 * pointing at the same path there.
 */
export function decodeValue(value: RestValue, db: Firestore): unknown {
  if ("nullValue" in value) return null;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return parseDouble(value.doubleValue);
  if ("timestampValue" in value) return parseTimestamp(value.timestampValue);
  if ("stringValue" in value) return value.stringValue;
  if ("bytesValue" in value) return Buffer.from(value.bytesValue, "base64");
  if ("referenceValue" in value) return db.doc(docPathFromName(value.referenceValue));
  if ("geoPointValue" in value) {
    return new GeoPoint(value.geoPointValue.latitude ?? 0, value.geoPointValue.longitude ?? 0);
  }
  if ("arrayValue" in value) return (value.arrayValue.values ?? []).map((v) => decodeValue(v, db));
  if ("mapValue" in value) return decodeFields(value.mapValue.fields ?? {}, db);
  throw new Error(`Unsupported Firestore value: ${JSON.stringify(value).slice(0, 120)}`);
}

export function decodeFields(fields: RestFields, db: Firestore): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(fields)) out[key] = decodeValue(v, db);
  return out;
}

/** Admin SDK value → REST value (for backups). */
export function encodeValue(value: unknown): RestValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: Number.isFinite(value) ? value : String(value) };
  }
  if (typeof value === "bigint") return { integerValue: value.toString() };
  if (typeof value === "string") return { stringValue: value };
  if (value instanceof Timestamp) return { timestampValue: formatTimestamp(value) };
  if (value instanceof Date) return { timestampValue: formatTimestamp(Timestamp.fromDate(value)) };
  if (value instanceof GeoPoint) return { geoPointValue: { latitude: value.latitude, longitude: value.longitude } };
  if (value instanceof DocumentReference) {
    return { referenceValue: `projects/-/databases/(default)/documents/${value.path}` };
  }
  if (value instanceof Uint8Array) return { bytesValue: Buffer.from(value).toString("base64") };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === "object") return { mapValue: { fields: encodeFields(value as Record<string, unknown>) } };
  throw new Error(`Cannot encode a ${typeof value} for Firestore.`);
}

export function encodeFields(data: Record<string, unknown>): RestFields {
  const out: RestFields = {};
  for (const [key, v] of Object.entries(data)) {
    if (v === undefined) continue;
    out[key] = encodeValue(v);
  }
  return out;
}

/**
 * A stable string for "are these two docs the same?". Keys are sorted, and
 * numbers compare by value (Firestore stores 8 and 8.0 differently, the app
 * doesn't care), so the preview only reports real changes.
 */
export function fingerprintData(data: Record<string, unknown> | undefined): string {
  return JSON.stringify(canonical(data ?? null));
}

function canonical(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Timestamp) return { $ts: `${value.seconds}.${value.nanoseconds}` };
  if (value instanceof GeoPoint) return { $geo: [value.latitude, value.longitude] };
  if (value instanceof DocumentReference) return { $ref: value.path };
  if (value instanceof Uint8Array) return { $bytes: Buffer.from(value).toString("base64") };
  if (typeof value === "number" && !Number.isFinite(value)) return { $num: String(value) };
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      if (obj[key] === undefined) continue;
      out[key] = canonical(obj[key]);
    }
    return out;
  }
  return value;
}
