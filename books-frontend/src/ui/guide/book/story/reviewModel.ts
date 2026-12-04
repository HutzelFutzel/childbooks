/**
 * What the review page shows, from the three-way merge plan.
 *
 * The review is drawn on the same page, in the same type, as the editor: the
 * story's own text with the proposed changes marked where they land. A change
 * keeps the words it shares with the text around it in the plain story and
 * marks only the part that differs, widened to whole words.
 *
 * Section headings (`### Title` lines) become the same headings the editor
 * draws, so a section never jumps when a review opens or closes.
 */
import type { StoryMergePlan, StoryReviewChange } from "../../../../core/story/revision";

/** How a change reads on the page and in its card. */
export type ChangeKind = "add" | "del" | "rw" | "cf";

export interface ChangeView {
  id: string;
  /** 1-based, in reading order. */
  n: number;
  kind: ChangeKind;
  change: StoryReviewChange;
  /** Shared words before the changed part. */
  prefix: string;
  /** The changed part as the story reads now (for a conflict: the reader's own words). */
  before: string;
  /** The changed part as suggested. */
  after: string;
  /** `before` and `after` with the spaces around them, as they join the story. */
  beforeRaw: string;
  afterRaw: string;
  /** Shared words after the changed part. */
  suffix: string;
  /** The change overlaps one shown earlier; it has a pin but no words of its own on the page. */
  detached: boolean;
}

export type PageRun =
  | { type: "text"; text: string }
  | { type: "author"; text: string }
  | { type: "heading"; title: string; index: number }
  | { type: "change"; view: ChangeView };

const HEADING = /(^|\n)[ \t]*#{1,3}[ \t]+([^\n]*)/g;

function isWordCharacter(value: string | undefined): boolean {
  return Boolean(value && /[\p{L}\p{N}]/u.test(value));
}

/**
 * Keep shared context in the normal manuscript and put only the changed core
 * inside the mark. Boundaries are expanded to whole words.
 */
export function splitChangeContext(before: string, after: string) {
  let prefixLength = 0;
  while (prefixLength < before.length && prefixLength < after.length && before[prefixLength] === after[prefixLength]) {
    prefixLength += 1;
  }
  if (prefixLength < before.length && prefixLength < after.length) {
    while (
      prefixLength > 0 &&
      isWordCharacter(before[prefixLength - 1]) &&
      (isWordCharacter(before[prefixLength]) || isWordCharacter(after[prefixLength]))
    ) {
      prefixLength -= 1;
    }
  }

  let suffixLength = 0;
  while (
    suffixLength < before.length - prefixLength &&
    suffixLength < after.length - prefixLength &&
    before[before.length - suffixLength - 1] === after[after.length - suffixLength - 1]
  ) {
    suffixLength += 1;
  }
  while (suffixLength > 0) {
    const beforeStart = before.length - suffixLength;
    const afterStart = after.length - suffixLength;
    if (
      !isWordCharacter(before[beforeStart]) ||
      (!isWordCharacter(before[beforeStart - 1]) && !isWordCharacter(after[afterStart - 1]))
    ) {
      break;
    }
    suffixLength -= 1;
  }

  const beforeRaw = before.slice(prefixLength, before.length - suffixLength);
  const afterRaw = after.slice(prefixLength, after.length - suffixLength);
  return {
    prefix: before.slice(0, prefixLength),
    before: beforeRaw.trim(),
    after: afterRaw.trim(),
    beforeRaw,
    afterRaw,
    suffix: suffixLength > 0 ? before.slice(-suffixLength) : "",
  };
}

export function changeViews(plan: StoryMergePlan): ChangeView[] {
  const detachedIds = new Set(
    plan.segments.flatMap((segment) => (segment.type === "change" && segment.detached ? [segment.change.id] : [])),
  );
  return plan.changes.map((change, index) => {
    const display = splitChangeContext(change.currentText, change.suggestedText);
    const kind: ChangeKind = change.conflict
      ? "cf"
      : !display.before && display.after
        ? "add"
        : display.before && !display.after
          ? "del"
          : "rw";
    return { id: change.id, n: index + 1, kind, change, ...display, detached: detachedIds.has(change.id) };
  });
}

/** Split plain text at `### Title` lines; the lines become headings, their blank lines go with them. */
function pushText(runs: PageRun[], text: string, type: "text" | "author", counter: { headings: number }) {
  let at = 0;
  for (const match of text.matchAll(HEADING)) {
    const start = match.index + match[1].length;
    const before = text.slice(at, match.index).replace(/\n+$/, "");
    if (before) runs.push({ type, text: before });
    runs.push({ type: "heading", title: match[2].trim(), index: counter.headings++ });
    at = start + match[0].length - match[1].length;
    // The blank line after a heading is the heading's own spacing.
    while (text[at] === "\n") at += 1;
  }
  const rest = text.slice(at);
  if (rest) runs.push({ type, text: rest });
}

/** The page, in reading order. */
export function pageRuns(plan: StoryMergePlan, views: ChangeView[]): PageRun[] {
  const byId = new Map(views.map((view) => [view.id, view]));
  const runs: PageRun[] = [];
  const counter = { headings: 0 };
  for (const segment of plan.segments) {
    if (segment.type === "unchanged") pushText(runs, segment.text, "text", counter);
    else if (segment.type === "author") pushText(runs, segment.text, "author", counter);
    else {
      const view = byId.get(segment.change.id);
      if (!view) continue;
      if (view.prefix && !view.detached) pushText(runs, view.prefix, "text", counter);
      runs.push({ type: "change", view });
      if (view.suffix && !view.detached) pushText(runs, view.suffix, "text", counter);
    }
  }
  // A blank line before a heading belongs to the heading's spacing, not the text.
  for (let i = 0; i < runs.length - 1; i++) {
    const run = runs[i];
    if (runs[i + 1].type === "heading" && (run.type === "text" || run.type === "author")) {
      run.text = run.text.replace(/\n+$/, "");
    }
  }
  // The story never starts with blank lines.
  const first = runs[0];
  if (first && (first.type === "text" || first.type === "author")) first.text = first.text.replace(/^\n+/, "");
  return runs;
}
