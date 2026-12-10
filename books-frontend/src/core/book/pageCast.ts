/**
 * Who is on a page, by name.
 *
 * A page is drawn with a reference sheet for each person (or thing, or place)
 * it lists in `anchorIds`. "Add Amanda to page 3" only draws *Amanda* when she
 * is on that list: otherwise the picture gets a stranger. The app resolves the
 * names, never the model, the same way it resolves page numbers.
 *
 * Pure: a project and a sentence in, a project out.
 */
import { getCursor, updateNodeContent } from "../versioning";
import { COVER_BACK_ID, COVER_FRONT_ID, type Anchor, type CoverSpec, type Project, type ScreenplayDoc } from "../types";
import { anchorNameKeys, effectiveAnchorIds, normalizeAnchorName } from "./anchorRefs";

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether `text` says `name` as a word (or words), not as part of another word. */
function mentionsName(text: string, name: string): boolean {
  const key = normalizeAnchorName(name);
  if (key.length < 2) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escape(key)}($|[^\\p{L}\\p{N}])`, "iu").test(text.toLowerCase());
}

/** The book's people, things and places the sentence names, in the order the book lists them. */
export function anchorsNamedIn(text: string, anchors: readonly Anchor[] | undefined): Anchor[] {
  return (anchors ?? []).filter(
    (anchor) => anchor.include !== false && anchorNameKeys(anchor).some((key) => mentionsName(text, key)),
  );
}

/** One name the reader wrote, resolved to an anchor of the book; null when the book has nobody by that name. */
export function anchorByName(name: string, anchors: readonly Anchor[] | undefined): Anchor | null {
  const key = normalizeAnchorName(name);
  if (!key) return null;
  const find = (wanted: string) => (anchors ?? []).find((anchor) => anchorNameKeys(anchor).includes(wanted)) ?? null;
  const exact = find(key);
  if (exact) return exact;
  // The reader's own possessive ("Hugos", "Hugo's") still means the person, when nobody is named that.
  const bare = key.replace(/['’]s$/u, "");
  if (bare !== key) return find(bare);
  return key.length > 3 && key.endsWith("s") ? find(key.slice(0, -1)) : null;
}

/** Who a page or cover is drawn with, and who its words name that is not in the picture. */
type Listed = CastListing;

function listedOn(doc: ScreenplayDoc, unitId: string): Listed | null {
  if (unitId === COVER_FRONT_ID) return doc.frontCover ?? null;
  if (unitId === COVER_BACK_ID) return doc.backCover ?? null;
  return doc.spreads.find((spread) => spread.id === unitId) ?? null;
}

/** The people, things and places a page or cover is drawn with, as the book will draw it. */
export function castOnPage(project: Project, unitId: string): string[] {
  if (!project.screenplay) return [];
  const listed = listedOn(getCursor(project.screenplay).content, unitId);
  return listed ? effectiveAnchorIds(project.anchors, { anchorIds: listed.anchorIds ?? [], anchorNames: listed.anchorNames }) : [];
}

/**
 * Whether a page is now drawn with somebody its picture was not made with. A
 * change like that is a new picture of the page, not an edit that can stay in place.
 */
export function gainedCast(project: Project, unitId: string): boolean {
  const tree = project.illustrations?.[unitId];
  if (!tree) return false;
  const used = new Set((getCursor(tree).content.references ?? []).map((use) => use.anchorId));
  return castOnPage(project, unitId).some((id) => !used.has(id));
}

/** Words just before a name that take the person off the picture ("remove Max", "without Mia"). */
const TAKES_OFF = /(?:^|[^\p{L}])(?:remove|delete|without|erase|minus|drop|take\s+(?:out|off|away)|get\s+rid\s+of|no|ohne|entfern\w*|l(?:ö|oe)sch\w*|kein\w*)(?:\s+(?:the|der|die|das|den|dem)\b)?\s*$/iu;

/**
 * The people a typed picture change names who are not on these pages yet, so the
 * picture is drawn with their sheet: "Leo is on the cover twice, one should be Max"
 * needs Max on the cover, or the redraw only has Leo to draw from and draws him
 * twice again. Somebody the sentence takes off ("remove Max") is not added.
 */
export function castNamedForChange(project: Project, unitIds: readonly string[], sentence: string): string[] {
  const text = sentence.toLowerCase();
  return anchorsNamedIn(sentence, project.anchors)
    .filter((anchor) => {
      const takenOff = anchorNameKeys(anchor).some((key) => {
        const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escape(normalizeAnchorName(key))}($|[^\\p{L}\\p{N}])`, "giu");
        return [...text.matchAll(re)].some((match) => {
          const before = text.slice(Math.max(0, match.index! - 30), match.index! + (match[1]?.length ?? 0));
          return TAKES_OFF.test(before);
        });
      });
      return !takenOff;
    })
    .map((anchor) => anchor.id)
    .filter((id) => unitIds.some((unitId) => listedOnPage(project, unitId) && !castOnPage(project, unitId).includes(id)));
}

function listedOnPage(project: Project, unitId: string): boolean {
  return Boolean(project.screenplay && listedOn(getCursor(project.screenplay).content, unitId));
}

/** The people on each of these pages, for a later {@link restoreCast}. Only pages that exist. */
export function castSnapshot(project: Project, unitIds: readonly string[]): Record<string, Listed> {
  const out: Record<string, Listed> = {};
  if (!project.screenplay) return out;
  const doc = getCursor(project.screenplay).content;
  for (const id of unitIds) {
    const listed = listedOn(doc, id);
    if (listed) {
      out[id] = {
        anchorIds: [...(listed.anchorIds ?? [])],
        ...(listed.anchorNames ? { anchorNames: [...listed.anchorNames] } : {}),
        ...(listed.offstageIds ? { offstageIds: [...listed.offstageIds] } : {}),
        ...(listed.hints ? { hints: listed.hints.map((h) => ({ ...h })) } : {}),
      };
    }
  }
  return out;
}

/** Every page whose cast differs between two versions of the book. */
export function pagesWithCastChange(before: Project, after: Project): string[] {
  if (!before.screenplay || !after.screenplay || before.screenplay === after.screenplay) return [];
  const was = getCursor(before.screenplay).content;
  const now = getCursor(after.screenplay).content;
  const ids = [...now.spreads.map((spread) => spread.id), COVER_FRONT_ID, COVER_BACK_ID];
  return ids.filter((id) => {
    const a = listedOn(was, id)?.anchorIds ?? [];
    const b = listedOn(now, id)?.anchorIds ?? [];
    return a.length !== b.length || a.some((anchor, index) => anchor !== b[index]);
  });
}

/** Put each page's cast back as a snapshot had it. Pages that are gone are skipped. */
export function restoreCast(project: Project, saved: Record<string, Listed>): Project {
  const tree = project.screenplay;
  if (!tree || Object.keys(saved).length === 0) return project;
  const doc = structuredClone(getCursor(tree).content);
  for (const [id, listed] of Object.entries(saved)) {
    const target = listedOn(doc, id);
    if (!target) continue;
    writeListing(target, structuredClone(listed));
  }
  return { ...project, screenplay: updateNodeContent(tree, tree.cursorId, doc) };
}

interface CastListing {
  anchorIds: string[];
  anchorNames?: string[];
  offstageIds?: string[];
  hints?: { anchorId: string; hint: string }[];
}

/**
 * A page with its picture's cast set to `anchorIds`, and what the plan said
 * about who is not in the picture kept true to it: someone now drawn is no
 * longer off the picture, and a hint stays only for someone still drawn. A
 * person put on the page by hand is drawn whole, so they keep no hint.
 */
export function withCastListing<T extends CastListing>(listing: T, anchorIds: readonly string[], anchorNames?: string[]): T {
  const ids = [...anchorIds];
  const before = new Set(listing.anchorIds ?? []);
  const next: T = { ...listing, anchorIds: ids, ...(anchorNames ? { anchorNames } : {}) };
  const offstage = (listing.offstageIds ?? []).filter((id) => !ids.includes(id));
  const hints = (listing.hints ?? []).filter((h) => ids.includes(h.anchorId) && before.has(h.anchorId));
  if (offstage.length > 0) next.offstageIds = offstage;
  else delete next.offstageIds;
  if (hints.length > 0) next.hints = hints;
  else delete next.hints;
  return next;
}

/** Copy a listing's cast fields onto a page held inside a cloned plan, dropping the ones it no longer has. */
function writeListing(target: CastListing, from: CastListing): void {
  target.anchorIds = from.anchorIds;
  if (from.anchorNames) target.anchorNames = from.anchorNames;
  else delete target.anchorNames;
  if (from.offstageIds) target.offstageIds = from.offstageIds;
  else delete target.offstageIds;
  if (from.hints) target.hints = from.hints;
  else delete target.hints;
}

/** These anchors are on every one of these pages (added, not replaced), with their names recorded for self-healing. */
export function withPageCast(project: Project, unitIds: readonly string[], anchorIds: readonly string[]): Project {
  const tree = project.screenplay;
  if (!tree || anchorIds.length === 0) return project;
  const byId = new Map((project.anchors ?? []).map((anchor) => [anchor.id, anchor]));
  const add = anchorIds.filter((id) => byId.has(id));
  if (add.length === 0) return project;
  const doc: ScreenplayDoc = structuredClone(getCursor(tree).content);
  let changed = false;
  for (const unitId of unitIds) {
    const target = listedOn(doc, unitId);
    if (!target) continue;
    const here = effectiveAnchorIds(project.anchors, { anchorIds: target.anchorIds ?? [], anchorNames: target.anchorNames });
    const next = [...new Set([...here, ...add])];
    if (next.length === here.length) continue;
    writeListing(target, withCastListing(target, next, next.map((id) => byId.get(id)?.name ?? "")));
    changed = true;
  }
  return changed ? { ...project, screenplay: updateNodeContent(tree, tree.cursorId, doc) } : project;
}
