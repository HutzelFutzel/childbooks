/**
 * Lead pages: the page each place is drawn from.
 *
 * Pages are drawn side by side and know nothing of each other, so the same room
 * came out turned around on some of them. One page per place is drawn first (its
 * lead), and the other wide pages that show the place are drawn with it as a
 * reference. A page that is already drawn from the place's current sheet leads
 * without any waiting.
 *
 * Wide pages only: an illustrator shown another page copies its framing too,
 * whatever it is told, which turned medium and close shots into the same wide
 * one. Those draw from the place's sheet, and the side check
 * (`pipeline/placeSides`) catches one that turned it around.
 *
 * Only a place whose sheet draws the fixed set views takes part, so a book made
 * before those keeps drawing as it did. Covers never take part: they are staged
 * on their own, and the front cover must not wait.
 */
import { artStyleKey } from "../prompts/style";
import { currentAnchorImage } from "../pipeline/provenance";
import { COVER_BACK_ID, COVER_FRONT_ID, type Anchor, type Project, type ScreenplaySpread } from "../types";
import { effectiveAnchorIds } from "./anchorRefs";
import { spreadsById } from "./units";

export interface LeadPage {
  leadId: string;
  /** The lead is drawn in the same run, so the page has to wait for it. */
  waits: boolean;
}

const takesALead = (spread: ScreenplaySpread): boolean => spread.shot?.size === "wide";

const isDrawnPage = (spread: ScreenplaySpread): boolean =>
  spread.id !== COVER_FRONT_ID &&
  spread.id !== COVER_BACK_ID &&
  !spread.placeholder &&
  !spread.blankCanvas &&
  spread.completion !== "text" &&
  spread.completion !== "blank";

/** How much of its place a page shows: the whole place from its main view is the best lead. */
function leadScore(spread: ScreenplaySpread): number {
  const view = spread.view === "main" || !spread.view ? 4 : spread.view === "above" ? 0 : 2;
  const size = spread.shot?.size;
  return view + (size === "wide" ? 2 : size === "medium" ? 1 : 0);
}

/**
 * The lead of each page in `fresh` (pages about to be drawn anew) that has one.
 * `sheets` are the reference sheets drawn anew in the same run.
 */
export function planLeadPages(
  project: Project,
  fresh: readonly string[],
  sheets: ReadonlySet<string> = new Set(),
): Map<string, LeadPage> {
  const out = new Map<string, LeadPage>();
  const anchors = project.anchors ?? [];
  const byId = new Map(anchors.map((a) => [a.id, a]));
  const placeOf = (spread: ScreenplaySpread): Anchor | undefined =>
    effectiveAnchorIds(anchors, spread)
      .map((id) => byId.get(id))
      .find((a) => a?.type === "place" && (sheets.has(a.id) || Boolean(currentAnchorImage(a)?.layout?.setViews)));

  const byPlace = new Map<string, ScreenplaySpread[]>();
  for (const spread of spreadsById(project).values()) {
    const place = isDrawnPage(spread) ? placeOf(spread) : undefined;
    if (place) byPlace.set(place.id, [...(byPlace.get(place.id) ?? []), spread]);
  }

  const drawing = new Set(fresh);
  const style = artStyleKey(project.config.artStyle);
  for (const [placeId, pages] of byPlace) {
    const sheetVersion = byId.get(placeId)?.versions?.cursorId;
    // Drawn from the sheet as it is now, in the look the book has now.
    const standing = pages.filter((page) => {
      if (drawing.has(page.id) || sheets.has(placeId) || !sheetVersion) return false;
      const tree = project.illustrations?.[page.id];
      const drawn = tree?.nodes[tree.cursorId]?.content;
      return Boolean(
        drawn?.references?.some((r) => r.anchorId === placeId && !r.textOnly && r.versionId === sheetVersion) &&
          (!drawn.artStyleKey || drawn.artStyleKey === style),
      );
    });
    const inRun = pages.filter((page) => drawing.has(page.id));
    const best = (from: ScreenplaySpread[]) =>
      from.reduce<ScreenplaySpread | undefined>((top, page) => (!top || leadScore(page) > leadScore(top) ? page : top), undefined);
    const ready = best(standing);
    const lead = ready ?? best(inRun);
    if (!lead) continue;
    for (const page of inRun) {
      if (page.id !== lead.id && takesALead(page)) out.set(page.id, { leadId: lead.id, waits: !ready });
    }
  }
  return out;
}
