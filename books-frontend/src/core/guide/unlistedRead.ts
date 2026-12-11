/**
 * What the page plan reports as recurring but unlisted, and what a reading for
 * it changes in the plan.
 *
 * The plan names things the book has no reference for ("unlisted"). Most of
 * them are passing details (a tunnel, a butterfly) that one picture brief
 * carries well enough. Only something the PICTURES show again and again needs a
 * reference of its own, so only that is worth reading the story again for.
 *
 * When that reading adds just places or things, the plan does not need to be
 * made again: they go onto the pages whose pictures already show them. A new
 * person changes who is on each page, their outfit and where they stand, so
 * that still plans the pages again.
 */
import type { Anchor, ScreenplayDoc } from "../types";
import { textMentions } from "./people";

/** How many pictures must show something before it needs a reference of its own. */
export const UNLISTED_MIN_PICTURES = 2;

const LEADING_ARTICLE =
  /^(?:the|a|an|der|die|das|den|dem|des|ein|eine|einen|einem|einer|le|la|les|l'|un|une|el|los|las|il|lo|gli|uno|het|de|een)\s+/iu;

/** The words a subject goes by in a plan: its name, without its article, and its other names. */
function namesOf(name: string, aliases: readonly string[] = []): string[] {
  const out = new Set<string>();
  for (const raw of [name, ...aliases]) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    out.add(trimmed);
    const bare = trimmed.replace(LEADING_ARTICLE, "").trim();
    if (bare) out.add(bare);
  }
  return [...out];
}

/** How many of the plan's pictures show something by these names. */
export function picturesShowing(doc: ScreenplayDoc, name: string, aliases: readonly string[] = []): number {
  const names = namesOf(name, aliases);
  return doc.spreads.filter((spread) => textMentions(spread.illustration ?? "", names)).length;
}

/**
 * The unlisted things worth reading the story again for: those that at least
 * {@link UNLISTED_MIN_PICTURES} of the plan's pictures show.
 */
export function significantUnlisted(doc: ScreenplayDoc | undefined): string[] {
  if (!doc) return [];
  return (doc.unlisted ?? []).filter((name) => picturesShowing(doc, name) >= UNLISTED_MIN_PICTURES);
}

/**
 * The plan with new places and things put on the pages whose pictures show
 * them, or null when the reading changed more than that (a new or dropped
 * person, a dropped subject) and the pages must be planned again.
 *
 * A place goes only on a page that has no place yet: one picture is set in one
 * place, and a hill seen in the distance from the forest is not where the page is.
 */
export function withNewSubjectsOnPages(
  doc: ScreenplayDoc,
  before: readonly Anchor[],
  after: readonly Anchor[],
): ScreenplayDoc | null {
  const included = (anchors: readonly Anchor[]) => anchors.filter((anchor) => anchor.include);
  const beforeIds = new Set(included(before).map((anchor) => anchor.id));
  const afterById = new Map(included(after).map((anchor) => [anchor.id, anchor]));
  for (const id of beforeIds) {
    if (!afterById.has(id)) return null;
  }
  for (const anchor of included(before)) {
    if (afterById.get(anchor.id)?.type !== anchor.type) return null;
  }
  const added = [...afterById.values()].filter((anchor) => !beforeIds.has(anchor.id));
  if (added.some((anchor) => anchor.type === "character")) return null;
  if (added.length === 0) return doc;
  const typeOf = new Map(after.map((anchor) => [anchor.id, anchor.type]));
  return {
    ...doc,
    spreads: doc.spreads.map((spread) => {
      let ids = [...spread.anchorIds];
      let names = spread.anchorNames ? [...spread.anchorNames] : undefined;
      for (const anchor of added) {
        if (ids.includes(anchor.id) || spread.offstageIds?.includes(anchor.id)) continue;
        if (!textMentions(spread.illustration ?? "", namesOf(anchor.name, anchor.aliasNames))) continue;
        if (anchor.type === "place" && ids.some((id) => typeOf.get(id) === "place")) continue;
        ids = [...ids, anchor.id];
        // Names ride alongside ids in the same order, when the page keeps them.
        if (names && names.length === ids.length - 1) names = [...names, anchor.name];
      }
      if (ids.length === spread.anchorIds.length) return spread;
      return { ...spread, anchorIds: ids, ...(names ? { anchorNames: names } : {}) };
    }),
  };
}
