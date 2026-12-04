/**
 * Read string fields out of a JSON object that is still being written.
 *
 * A streamed structured answer arrives as text that is not JSON yet:
 * `{"title": "The Moon Bo` … `at", "story": "Once upon a ti` … A strict parser
 * can only read it at the very end. This reader walks the object's top level
 * and returns every wanted string field it has seen so far, the last one
 * possibly cut off. Escapes are decoded; an escape cut off at the end is left
 * out until the rest of it arrives, so the text never shows a stray backslash
 * and only ever grows.
 *
 * Pure and forgiving: anything it cannot follow ends the read with what it
 * has, never an error. The finished answer is still parsed and validated the
 * strict way (`providers/*`); this is only for showing the words as they come.
 */

export interface PartialFields {
  [key: string]: { value: string; complete: boolean } | undefined;
}

const ESCAPES: Record<string, string> = {
  '"': '"',
  "\\": "\\",
  "/": "/",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
};

interface StringRead {
  value: string;
  /** Index just past the closing quote, or -1 when the string is still open. */
  end: number;
}

/** A JSON string starting at the opening quote `raw[start]`. */
function readString(raw: string, start: number): StringRead {
  let value = "";
  let i = start + 1;
  while (i < raw.length) {
    const ch = raw[i]!;
    if (ch === '"') return { value, end: i + 1 };
    if (ch !== "\\") {
      // Half of a character written as a surrogate pair waits for its other half.
      if (i === raw.length - 1 && /[\uD800-\uDBFF]/.test(ch)) return { value, end: -1 };
      value += ch;
      i += 1;
      continue;
    }
    const next = raw[i + 1];
    if (next === undefined) return { value, end: -1 };
    if (next === "u") {
      const hex = raw.slice(i + 2, i + 6);
      if (hex.length < 4) return { value, end: -1 };
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
        i += 2;
        continue;
      }
      const code = parseInt(hex, 16);
      // A surrogate pair is two escapes; hold the first until the second arrives.
      if (code >= 0xd800 && code <= 0xdbff) {
        const low = raw.slice(i + 6, i + 12);
        if (low.length < 6) return { value, end: -1 };
        const lowCode = /^\\u[0-9a-fA-F]{4}$/.test(low) ? parseInt(low.slice(2), 16) : NaN;
        if (lowCode >= 0xdc00 && lowCode <= 0xdfff) {
          value += String.fromCharCode(code, lowCode);
          i += 12;
          continue;
        }
        i += 6;
        continue;
      }
      value += String.fromCharCode(code);
      i += 6;
      continue;
    }
    value += ESCAPES[next] ?? next;
    i += 2;
  }
  return { value, end: -1 };
}

/** Index past a value that is not wanted (number, literal, object, array, string), or -1 if it is still open. */
function skipValue(raw: string, start: number): number {
  const first = raw[start];
  if (first === '"') return readString(raw, start).end;
  if (first === "{" || first === "[") {
    let depth = 0;
    let i = start;
    while (i < raw.length) {
      const ch = raw[i]!;
      if (ch === '"') {
        const end = readString(raw, i).end;
        if (end === -1) return -1;
        i = end;
        continue;
      }
      if (ch === "{" || ch === "[") depth += 1;
      else if (ch === "}" || ch === "]") {
        depth -= 1;
        if (depth === 0) return i + 1;
      }
      i += 1;
    }
    return -1;
  }
  let i = start;
  while (i < raw.length && !/[,}\]\s]/.test(raw[i]!)) i += 1;
  return i < raw.length ? i : -1;
}

function skipSpace(raw: string, i: number): number {
  while (i < raw.length && /\s/.test(raw[i]!)) i += 1;
  return i;
}

/**
 * The wanted string fields of the top-level object in `raw`, as far as they
 * have been written. A field not reached yet is absent.
 */
export function readPartialFields(raw: string, keys: readonly string[]): PartialFields {
  const out: PartialFields = {};
  const wanted = new Set(keys);
  let i = raw.indexOf("{");
  if (i === -1) return out;
  i += 1;
  for (;;) {
    i = skipSpace(raw, i);
    if (raw[i] === ",") i = skipSpace(raw, i + 1);
    if (i >= raw.length || raw[i] !== '"') return out;
    const key = readString(raw, i);
    if (key.end === -1) return out;
    i = skipSpace(raw, key.end);
    if (raw[i] !== ":") return out;
    i = skipSpace(raw, i + 1);
    if (i >= raw.length) return out;
    if (wanted.has(key.value) && raw[i] === '"') {
      const value = readString(raw, i);
      out[key.value] = { value: value.value, complete: value.end !== -1 };
      if (value.end === -1) return out;
      i = value.end;
      continue;
    }
    const end = skipValue(raw, i);
    if (end === -1) return out;
    i = end;
  }
}
