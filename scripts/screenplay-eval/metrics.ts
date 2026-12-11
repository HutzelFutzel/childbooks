/**
 * Deterministic checks of a page plan against its fixture's expectations.
 *
 * Every number here is computed from the plan alone, the same way every run,
 * so a change to the prompts or the pipeline moves it for a reason. What code
 * cannot judge (does a picture add to the words, is the book alive) is left to
 * the judge in judge.ts.
 */
import { paginate } from "../../books-frontend/src/core/pipeline/pagination";
import { buildIllustrationPrompt } from "../../books-frontend/src/core/pipeline/illustration";
import type { ScreenplayProblem } from "../../books-frontend/src/core/pipeline/screenplayCheck";
import type { Anchor, BookConfig, ScreenplayDoc, ScreenplaySpread } from "../../books-frontend/src/core/types";
import type { Expectations } from "./fixtures";

export type Visibility = "drawn" | "hinted" | "absent";

/** How a character is shown on a page: whole, only a clue (`hints`), or not at all. */
export function visibilityOf(spread: ScreenplaySpread, anchorId: string): Visibility {
  if (!spread.anchorIds.includes(anchorId)) return "absent";
  return spread.hints?.some((h) => h.anchorId === anchorId) ? "hinted" : "drawn";
}

/** Shot size and camera angle, read from the page's own note. */
export interface Shot {
  size: "extreme-close" | "close" | "medium" | "wide" | null;
  angle: "high" | "low" | "eye" | null;
}

/** A structured shot when the plan has one, otherwise read from the layout note. */
export function shotOf(spread: ScreenplaySpread): Shot {
  const structured = (spread as { shot?: Partial<Shot> }).shot;
  if (structured?.size || structured?.angle) return { size: structured.size ?? null, angle: structured.angle ?? null };
  const note = `${spread.layoutNote ?? ""}`.toLowerCase();
  const size: Shot["size"] = /extreme[- ]close|macro/.test(note)
    ? "extreme-close"
    : /close[- ]?up|\bclose\b|tight/.test(note)
      ? "close"
      : /wide|establishing|panoram|long shot|full[- ]scene/.test(note)
        ? "wide"
        : /medium|mid[- ]shot|waist|three[- ]quarter|full[- ]body/.test(note)
          ? "medium"
          : null;
  const angle: Shot["angle"] = /high[- ]angle|top[- ]down|overhead|bird|looking down|from above/.test(note)
    ? "high"
    : /low[- ]angle|worm|looking up|from below|floor level|ground level/.test(note)
      ? "low"
      : /eye[- ]level|straight[- ]on/.test(note)
        ? "eye"
        : null;
  return { size, angle };
}

export interface PlanMetrics {
  pages: number;
  pageTarget: number | null;
  spreads: number;
  wordless: number;
  /** Problems the pipeline's own check still reports, by code. */
  problems: Record<string, number>;
  wordsKept: boolean;
  cast: {
    /** Pages where an absent character must not be drawn. */
    absentChecks: number;
    /** Of those, pages where the plan draws them anyway. */
    absentDrawn: number;
    /** Of those, pages where the image prompt still names them. */
    absentInPrompt: number;
    presentChecks: number;
    presentMissing: number;
    /** Each failure, for reading the report. */
    failures: string[];
  };
  turns: {
    reveals: number;
    /** Reveals that sit behind a page turn from their setup. */
    behindTurn: number;
    failures: string[];
  };
  bigMoment: {
    /** 1 for a double spread (or the widest shot when spreads are off), 0.5 for a wide shot, 0 otherwise. */
    room: number | null;
    detail: string;
  };
  shots: {
    /** Share of pages whose shot size could be read. */
    readable: number;
    distinctSizes: number;
    distinctAngles: number;
    /** Share of neighbouring pages with the same shot size. */
    sameAsNeighbour: number;
    longestRun: number;
    sequence: string;
  };
  places: number;
  /** Share of pages where the book's side story shows; 0 when it has none. */
  sidePages: number;
  /** Clues (someone shown only in part) and how many face the page that finds them. */
  clues: { count: number; facing: number };
  /** Snippets the plan's pages do not carry, so a check could not run. */
  unmatched: string[];
}

const norm = (text: string) => text.toLowerCase().replace(/\s+/g, " ").replace(/[’']/g, "'").trim();

function pageWith(doc: ScreenplayDoc, snippet: string): number {
  const key = norm(snippet);
  return doc.spreads.findIndex((s) => !s.placeholder && norm(s.text ?? "").includes(key));
}

export function measurePlan(input: {
  doc: ScreenplayDoc;
  anchors: Anchor[];
  config: BookConfig;
  expect: Expectations;
  problems: ScreenplayProblem[];
}): PlanMetrics {
  const { doc, anchors, config, expect, problems } = input;
  const byName = new Map(anchors.map((a) => [a.name, a]));
  const spreads = doc.spreads.filter((s) => !s.placeholder);
  const unmatched: string[] = [];
  const pageOf = (snippet: string) => {
    const at = pageWith(doc, snippet);
    if (at < 0) unmatched.push(snippet);
    return at;
  };
  const printedPages = paginate(doc).pageMap;
  const firstPage = (index: number) => printedPages.get(doc.spreads[index]!.id)?.[0] ?? index + 1;
  // Page 1 is a right-hand page and the turn comes after every right-hand page,
  // so pages 2 and 3 face each other, then 4 and 5.
  const opening = (page: number) => Math.floor(page / 2);
  const label = (index: number) => `p${firstPage(index)}`;

  // ── Who is drawn ──────────────────────────────────────────────────────────
  const cast = { absentChecks: 0, absentDrawn: 0, absentInPrompt: 0, presentChecks: 0, presentMissing: 0, failures: [] as string[] };
  const presentPages = new Map<string, Set<number>>();
  for (const rule of expect.present ?? []) {
    const who = byName.get(rule.who);
    if (!who) continue;
    const pages = presentPages.get(who.id) ?? new Set<number>();
    for (const snippet of rule.onPagesWith) {
      const at = pageOf(snippet);
      if (at < 0) continue;
      pages.add(at);
      cast.presentChecks++;
      if (visibilityOf(doc.spreads[at]!, who.id) !== "drawn") {
        cast.presentMissing++;
        cast.failures.push(`${label(at)}: ${who.name} should be drawn ("${snippet}")`);
      }
    }
    presentPages.set(who.id, pages);
  }
  const checkedAbsent = new Set<string>();
  for (const rule of expect.absent ?? []) {
    const who = byName.get(rule.who);
    if (!who) continue;
    for (const snippet of rule.onPagesWith) {
      const at = pageOf(snippet);
      // A page that also carries the reveal may show them: the words say they are there.
      if (at < 0 || presentPages.get(who.id)?.has(at) || checkedAbsent.has(`${who.id}@${at}`)) continue;
      checkedAbsent.add(`${who.id}@${at}`);
      cast.absentChecks++;
      const spread = doc.spreads[at]!;
      const state = visibilityOf(spread, who.id);
      if (state === "drawn") {
        cast.absentDrawn++;
        cast.failures.push(`${label(at)}: ${who.name} is drawn but should not be ("${snippet}")`);
      }
      const referenced = spread.anchorIds.flatMap((id) => anchors.filter((a) => a.id === id));
      const offstageAnchors = (spread.offstageIds ?? []).flatMap((id) => anchors.filter((a) => a.id === id));
      const prompt = buildIllustrationPrompt({ spread, config, referencedAnchors: referenced, offstageAnchors, artDirection: doc.notes, sideLook: doc.sideStory?.look });
      // The whole prompt counts, the printed words too: the illustrator reads all of it.
      if (state !== "hinted" && new RegExp(`\\b${who.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(prompt)) {
        cast.absentInPrompt++;
        cast.failures.push(`${label(at)}: the image prompt still names ${who.name}`);
      }
    }
  }

  // ── Page turns ────────────────────────────────────────────────────────────
  const turns = { reveals: 0, behindTurn: 0, failures: [] as string[] };
  for (const { setup, reveal } of expect.reveals ?? []) {
    const a = pageOf(setup);
    const b = pageOf(reveal);
    if (a < 0 || b < 0) continue;
    turns.reveals++;
    const before = firstPage(a);
    const after = firstPage(b);
    if (opening(after) > opening(before)) turns.behindTurn++;
    else
      turns.failures.push(
        a === b
          ? `p${before}: "${reveal}" is on the same page as its setup`
          : `p${before}/p${after}: "${reveal}" faces its setup "${setup}", so nothing waits behind the turn`,
      );
  }

  // ── The high point ────────────────────────────────────────────────────────
  let bigMoment: PlanMetrics["bigMoment"] = { room: null, detail: "no high point set" };
  if (expect.bigMoment) {
    const at = pageOf(expect.bigMoment);
    if (at >= 0) {
      const spread = doc.spreads[at]!;
      const shot = shotOf(spread);
      const spreadsAllowed = config.spreadUsage !== "single";
      const room =
        spread.kind === "spread" ? 1 : shot.size === "wide" ? (spreadsAllowed ? 0.5 : 1) : spreadsAllowed ? 0 : 0.5;
      bigMoment = { room, detail: `${label(at)} ${spread.kind}, ${shot.size ?? "unread"} shot` };
    }
  }

  // ── Shots ─────────────────────────────────────────────────────────────────
  const seq = spreads.map(shotOf);
  const sizes = seq.map((s) => s.size);
  let same = 0;
  let run = 1;
  let longest = sizes.length ? 1 : 0;
  for (let i = 1; i < sizes.length; i++) {
    if (sizes[i] && sizes[i] === sizes[i - 1]) {
      same++;
      run++;
      longest = Math.max(longest, run);
    } else run = 1;
  }
  const short = { "extreme-close": "XC", close: "C", medium: "M", wide: "W" } as const;
  const shots = {
    readable: sizes.length ? sizes.filter(Boolean).length / sizes.length : 0,
    distinctSizes: new Set(sizes.filter(Boolean)).size,
    distinctAngles: new Set(seq.map((s) => s.angle).filter(Boolean)).size,
    sameAsNeighbour: sizes.length > 1 ? same / (sizes.length - 1) : 0,
    longestRun: longest,
    sequence: sizes.map((s) => (s ? short[s] : "?")).join(" "),
  };

  const placeIds = new Set(anchors.filter((a) => a.type === "place").map((a) => a.id));
  const places = new Set(spreads.flatMap((s) => s.anchorIds.filter((id) => placeIds.has(id)))).size;

  const problemCounts: Record<string, number> = {};
  for (const p of problems) problemCounts[p.code] = (problemCounts[p.code] ?? 0) + 1;

  // ── The side story and the clues ──────────────────────────────────────────
  const sidePages = doc.sideStory && spreads.length ? spreads.filter((s) => (s.sideStep ?? "").trim()).length / spreads.length : 0;
  const clues = { count: 0, facing: 0 };
  doc.spreads.forEach((spread, i) => {
    for (const hint of spread.hints ?? []) {
      clues.count++;
      const found = doc.spreads.findIndex(
        (later, k) => k > i && later.anchorIds.includes(hint.anchorId) && !(later.hints ?? []).some((h) => h.anchorId === hint.anchorId),
      );
      if (found >= 0 && opening(firstPage(found)) <= opening(firstPage(i))) {
        clues.facing++;
        turns.failures.push(`${label(i)}: a clue faces ${label(found)}, where they are found`);
      }
    }
  });

  return {
    sidePages,
    clues,
    pages: spreads.length,
    pageTarget: config.pageTarget?.pages ?? null,
    spreads: spreads.filter((s) => s.kind === "spread").length,
    wordless: spreads.filter((s) => s.wordless).length,
    problems: problemCounts,
    wordsKept: !problems.some((p) => p.code === "text-mismatch" || p.code === "verse-split"),
    cast,
    turns,
    bigMoment,
    shots,
    places,
    unmatched,
  };
}
