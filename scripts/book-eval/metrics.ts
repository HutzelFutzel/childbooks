/**
 * What a finished book shows without asking a model: how the words read over
 * the pictures (the ink each text box was given), whether neighbouring pages
 * frame their main subject the same way (from the subject boxes the binding
 * pass records), the shot plan's variety, failed work, and what it cost.
 */
import { getCursor } from "../../books-frontend/src/core/versioning";
import { costForUsage, costKey, type ModelCostTable, type UsageSample } from "../../books-frontend/src/core/config/modelCosts";
import type { InkChoice } from "../../books-frontend/src/core/book/regionAnalysis";
import { COVER_BACK_ID, COVER_FRONT_ID, type IllustrationImage, type Project, type ScreenplayDoc } from "../../books-frontend/src/core/types";

export interface UsageRecord {
  action: string;
  provider: string;
  model: string;
  modality: "text" | "image" | "decision";
  usage: UsageSample;
  step?: string;
  billable?: boolean;
}

export interface BookMetrics {
  pages: number;
  doubleSpreads: number;
  /** Text boxes measured over pictures. */
  inkBoxes: number;
  /** Share of those needing a shadow (readable only with help). */
  inkShadow: number | null;
  /** Share needing a plate (the picture left no readable room). */
  inkScrim: number | null;
  /** Share below the body-text contrast target of 4.5:1. */
  inkBelowTarget: number | null;
  /** Lowest contrast of any text box. */
  inkMinContrast: number | null;
  /** Share of neighbouring pages whose main subject sits at the same place and size. */
  sameFraming: number | null;
  /** Share of neighbouring pages planned with the same shot size. */
  sameShot: number | null;
  distinctShots: number;
  failedTasks: number;
  imageCalls: number;
  textCalls: number;
  costUsd: number | null;
  /** Calls the rate table could not price. */
  unpricedCalls: number;
  minutes: number;
}

const BODY_TARGET = 4.5;

function cursorImage(project: Project, id: string): IllustrationImage | null {
  const tree = project.illustrations?.[id];
  return tree ? getCursor(tree).content : null;
}

/** The interior spreads in reading order, without filler pages. */
export function interiorSpreads(project: Project): ScreenplayDoc["spreads"] {
  const doc = project.screenplay ? getCursor(project.screenplay).content : null;
  return (doc?.spreads ?? []).filter((s) => !s.placeholder);
}

function mainSubject(img: IllustrationImage | null, characterIds: Set<string>) {
  const boxes = (img?.depicted ?? []).filter((d) => d.anchorId && characterIds.has(d.anchorId));
  return boxes.sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height)[0] ?? null;
}

export function measureBook(input: {
  project: Project;
  usage: UsageRecord[];
  costs: ModelCostTable;
  failedTasks: number;
  minutes: number;
}): BookMetrics {
  const { project } = input;
  const spreads = interiorSpreads(project);
  const characters = new Set((project.anchors ?? []).filter((a) => a.type === "character").map((a) => a.id));

  const inks: InkChoice[] = [];
  for (const id of [COVER_FRONT_ID, ...spreads.map((s) => s.id), COVER_BACK_ID]) {
    const img = cursorImage(project, id);
    for (const ink of Object.values(img?.textInk ?? {})) if (ink) inks.push(ink);
  }
  const share = (n: number) => (inks.length ? n / inks.length : null);

  let samePairs = 0;
  let framed = 0;
  let sameShots = 0;
  for (let i = 1; i < spreads.length; i++) {
    const a = mainSubject(cursorImage(project, spreads[i - 1]!.id), characters);
    const b = mainSubject(cursorImage(project, spreads[i]!.id), characters);
    if (a && b) {
      framed++;
      const ca = { x: a.box.x + a.box.width / 2, y: a.box.y + a.box.height / 2 };
      const cb = { x: b.box.x + b.box.width / 2, y: b.box.y + b.box.height / 2 };
      const areaA = a.box.width * a.box.height;
      const areaB = b.box.width * b.box.height;
      const ratio = areaA && areaB ? Math.max(areaA, areaB) / Math.min(areaA, areaB) : Infinity;
      if (Math.hypot(ca.x - cb.x, ca.y - cb.y) < 0.1 && ratio < 1.35) samePairs++;
    }
    if (spreads[i - 1]!.shot?.size && spreads[i - 1]!.shot?.size === spreads[i]!.shot?.size) sameShots++;
  }

  let cost = 0;
  let unpriced = 0;
  for (const u of input.usage) {
    const value = costForUsage(input.costs.models[costKey(u.provider, u.model)], u.usage);
    if (value === null) unpriced++;
    else cost += value;
  }

  return {
    pages: spreads.length,
    doubleSpreads: spreads.filter((s) => s.kind === "spread").length,
    inkBoxes: inks.length,
    inkShadow: share(inks.filter((i) => i.treatment === "shadow").length),
    inkScrim: share(inks.filter((i) => i.treatment === "scrim").length),
    inkBelowTarget: share(inks.filter((i) => i.contrast < BODY_TARGET).length),
    inkMinContrast: inks.length ? Math.min(...inks.map((i) => i.contrast)) : null,
    sameFraming: framed ? samePairs / framed : null,
    sameShot: spreads.length > 1 ? sameShots / (spreads.length - 1) : null,
    distinctShots: new Set(spreads.map((s) => s.shot?.size).filter(Boolean)).size,
    failedTasks: input.failedTasks,
    imageCalls: input.usage.filter((u) => u.modality === "image").length,
    textCalls: input.usage.filter((u) => u.modality !== "image").length,
    costUsd: input.usage.length ? cost : null,
    unpricedCalls: unpriced,
    minutes: input.minutes,
  };
}
