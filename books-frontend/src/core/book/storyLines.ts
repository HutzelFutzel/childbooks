/**
 * The story as lines in every language of the book (`docs/MULTI_LANGUAGE.md`).
 *
 * A line is a verse line, or a paragraph of prose: one piece of the text
 * between line breaks. Languages are aligned on lines, and a line's id is
 * shared by every language, so "the English of line 3" is always the English
 * of the same thing the German line 3 says. Lines never move between
 * languages by position: when the lead's text changes, its new lines are
 * matched to the old ones by their words (`relineText`), and a line that was
 * only edited keeps its id, so its other languages stay attached (and are
 * known to be out of date until they are rewritten).
 *
 * Pure: the page-words gate (`pageWordsGate.ts`) and the language edits
 * (`languageEdits.ts`) use it, and the invariants hold it offline.
 */
import type { BookLanguageId } from "../config/bookLanguages";
import type { StoryLine } from "../types";
import { canonWords } from "./pageWords";

/**
 * A break the reader made inside one line (Enter in a shown line): where the
 * line wraps on the page, never a new line of the story, so one language's
 * typing can never shift another's alignment.
 */
export const SOFT_BREAK = " ";

let counter = 0;
export function newLineId(): string {
  counter = (counter + 1) % 1_000_000;
  return `ln_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** A line's words as plain text: soft breaks are spaces, runs of space are one. */
export function plainLine(text: string | undefined): string {
  return (text ?? "").replace(new RegExp(SOFT_BREAK, "g"), " ").replace(/[ \t]+/g, " ").trim();
}

/** A line's text in one fixed shape: each piece between soft breaks trimmed, spacing collapsed, empty pieces gone. */
export function lineForm(text: string | undefined): string {
  return (text ?? "")
    .split(SOFT_BREAK)
    .map((piece) => piece.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(SOFT_BREAK);
}

/**
 * A new line waiting for its lead: started by the parent in another language
 * (`StoryLine.waiting`), with words in that language and none yet in the lead.
 */
export function isWaiting(line: StoryLine, lead: BookLanguageId): boolean {
  return Boolean(line.waiting && line.waiting !== lead && !plainLine(line.text[lead]) && plainLine(line.text[line.waiting]));
}

/** A line the book keeps: it has words in the lead, or it is waiting for them. */
export function isKeptLine(line: StoryLine, lead: BookLanguageId): boolean {
  return Boolean(plainLine(line.text[lead])) || isWaiting(line, lead);
}

/** Two texts of one line say the same words (soft breaks and spacing aside). */
export function sameLine(a: string | undefined, b: string | undefined): boolean {
  return plainLine(a) === plainLine(b);
}

/** The pieces of a text, one per line, with what followed each. */
export function splitLines(text: string): { text: string; sep?: StoryLine["sep"] }[] {
  const blocks = canonWords(text.replace(new RegExp(SOFT_BREAK, "g"), " "))
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  const out: { text: string; sep?: StoryLine["sep"] }[] = [];
  blocks.forEach((block, b) => {
    const rows = block
      .split("\n")
      .map((row) => row.trim())
      .filter(Boolean);
    rows.forEach((row, r) => {
      const last = r === rows.length - 1;
      out.push({ text: row, ...(last ? (b === blocks.length - 1 ? {} : { sep: "paragraph" as const }) : { sep: "line" as const }) });
    });
  });
  return out;
}

/**
 * The lines in one language as plain text, joined the way the lead is laid
 * out. A line with no text in that language yet is left out.
 */
export function joinLines(lines: readonly StoryLine[], lang: BookLanguageId): string {
  let out = "";
  let pending = "";
  for (const line of lines) {
    const text = plainLine(line.text[lang]);
    if (!text) continue;
    out += pending + text;
    pending = line.sep === "line" ? "\n" : "\n\n";
  }
  return out;
}

/** The lead's text the lines say, in the shape `canonWords` gives, for comparing with a plain text. */
export function linesSay(lines: readonly StoryLine[], lead: BookLanguageId, text: string): boolean {
  return joinLines(lines, lead) === joinPieces(splitLines(text));
}

function joinPieces(pieces: { text: string; sep?: StoryLine["sep"] }[]): string {
  return pieces.map((piece, i) => plainLine(piece.text) + (i === pieces.length - 1 ? "" : piece.sep === "line" ? "\n" : "\n\n")).join("");
}

/**
 * New lines for the lead's new text, keeping the ids (and so every other
 * language) of the lines that stayed or were only edited. Lines that stayed
 * are matched by their words; between two matched lines, the old and new
 * lines pair up in order, so an edited line keeps its id. A line with no old
 * counterpart is new (no other language yet); an old line with no new one is
 * gone, with its other languages.
 */
export function relineText(previous: readonly StoryLine[], text: string, lead: BookLanguageId): StoryLine[] {
  const pieces = splitLines(text);
  const old = previous.filter((line) => plainLine(line.text[lead]));
  const relined = relineLead(old, pieces, lead);
  return withWaitingKept(previous, relined, lead);
}

/**
 * Lines waiting for their lead have no lead words to match, so they are put
 * back after the line they followed (or before the one they came before, or
 * first), wherever that line is now. A waiting line whose neighbours are all
 * gone goes at the end.
 */
function withWaitingKept(previous: readonly StoryLine[], relined: StoryLine[], lead: BookLanguageId): StoryLine[] {
  const waiting = previous.filter((line) => isWaiting(line, lead));
  if (waiting.length === 0) return relined;
  const out = [...relined];
  for (const line of waiting) {
    const at = previous.indexOf(line);
    const before = previous.slice(0, at).reverse().find((other) => out.some((kept) => kept.id === other.id));
    const after = previous.slice(at + 1).find((other) => out.some((kept) => kept.id === other.id));
    if (before) out.splice(out.findIndex((kept) => kept.id === before.id) + 1, 0, line);
    else if (after) out.splice(out.findIndex((kept) => kept.id === after.id), 0, line);
    else if (at === 0) out.unshift(line);
    else out.push(line);
  }
  return out;
}

function relineLead(old: readonly StoryLine[], pieces: { text: string; sep?: StoryLine["sep"] }[], lead: BookLanguageId): StoryLine[] {
  const pairs = matchedLines(
    old.map((line) => plainLine(line.text[lead])),
    pieces.map((piece) => plainLine(piece.text)),
  );
  const oldFor = new Array<StoryLine | undefined>(pieces.length);
  const anchors: Array<[number, number]> = [[-1, -1], ...pairs, [old.length, pieces.length]];
  for (let k = 0; k < anchors.length - 1; k += 1) {
    const [oi, ni] = anchors[k]!;
    const [oj, nj] = anchors[k + 1]!;
    if (k > 0) oldFor[ni] = old[oi];
    // Lines between two that stayed pair up in order: an edited line keeps its id.
    for (let g = 1; ni + g < nj && oi + g < oj; g += 1) oldFor[ni + g] = old[oi + g];
  }
  const used = new Set<string>();
  return pieces.map((piece, index) => {
    const was = oldFor[index];
    const sep = piece.sep ? { sep: piece.sep } : {};
    if (!was || used.has(was.id)) return { id: newLineId(), text: { [lead]: piece.text }, ...sep };
    used.add(was.id);
    // Words that stayed keep the reader's soft breaks.
    const leadText = sameLine(was.text[lead], piece.text) ? was.text[lead]! : piece.text;
    const { sep: _oldSep, ...rest } = was;
    void _oldSep;
    return { ...rest, text: { ...was.text, [lead]: leadText }, ...sep };
  });
}

/** The longest run of equal lines the two lists share, as position pairs. */
function matchedLines(a: readonly string[], b: readonly string[]): Array<[number, number]> {
  const n = a.length;
  const m = b.length;
  const table: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }
  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) i += 1;
    else j += 1;
  }
  return pairs;
}

/** Whether a line's text in a language other than the lead was made from what the lead says now. */
export function isLineCurrent(line: StoryLine, lang: BookLanguageId, lead: BookLanguageId): boolean {
  if (lang === lead) return true;
  if (!plainLine(line.text[lang])) return false;
  const from = line.made?.[lang]?.from;
  return from !== undefined && sameLine(from, line.text[lead]);
}

/**
 * The line with new text in one language. The lead's text simply changes (the
 * others then read as out of date). Another language records what the lead
 * said when it was written, and whether the reader wrote it by hand.
 */
export function withLineText(
  line: StoryLine,
  lang: BookLanguageId,
  text: string,
  lead: BookLanguageId,
  by: "reader" | "translation",
): StoryLine {
  const next: StoryLine = { ...line, text: { ...line.text, [lang]: text } };
  if (lang === lead) {
    // The lead has words now: the line waits no longer.
    if (next.waiting && plainLine(text)) delete next.waiting;
    return next;
  }
  return {
    ...next,
    made: { ...line.made, [lang]: { from: line.text[lead] ?? "", ...(by === "reader" ? { hand: true } : {}) } },
  };
}

/** Lines whose ids repeat: never allowed, since a shown span finds its line by id. */
export function repeatedLineIds(lines: readonly StoryLine[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const line of lines) {
    if (seen.has(line.id)) repeated.add(line.id);
    seen.add(line.id);
  }
  return [...repeated];
}
