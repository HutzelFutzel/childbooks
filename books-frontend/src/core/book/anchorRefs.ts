/**
 * Anchor reference integrity helpers.
 *
 * Spreads and covers reference anchors *by id*. Two things can break those
 * links, both of which manifest as "anchors are ignored" when generating pages:
 *
 *  1. Re-analyzing the story mints brand-new anchor ids, orphaning every page
 *     reference to the old ids ("id drift").
 *  2. Even without re-analysis, a stored id can fall out of sync with the
 *     current anchor set.
 *
 * `reconcileAnchorIds` prevents (1) by preserving stable ids across re-analysis.
 * `effectiveAnchorIds` heals (2) at read time by falling back to the anchor name
 * recorded alongside each id. Both are pure and platform-agnostic so the client
 * and the backend worker resolve references identically.
 */
import type { Anchor } from "../types";

/** Normalize an anchor name for tolerant matching (case/whitespace/articles). */
export function normalizeAnchorName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^(the|a|an)\s+/, "");
}

/** Unique normalized keys for an anchor's current name and any aliases. */
export function anchorNameKeys(anchor: Pick<Anchor, "name" | "aliasNames">): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const raw of [anchor.name, ...(anchor.aliasNames ?? [])]) {
    const key = normalizeAnchorName(raw);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

/**
 * Union of alias labels, dropping blanks and anything that normalizes to the
 * canonical name. Returns `undefined` when nothing remains so stored anchors
 * stay free of empty arrays.
 */
export function mergeAliasNames(
  canonicalName: string,
  ...lists: Array<readonly string[] | undefined>
): string[] | undefined {
  const seen = new Set<string>([normalizeAnchorName(canonicalName)].filter(Boolean));
  const out: string[] = [];
  for (const list of lists) {
    for (const raw of list ?? []) {
      const trimmed = raw.trim();
      const key = normalizeAnchorName(trimmed);
      if (!trimmed || !key || seen.has(key)) continue;
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out.length > 0 ? out : undefined;
}

/** The most names an anchor keeps besides its own; the newest stay. */
export const ALIAS_LIMIT = 8;

/** Aliases bounded to `ALIAS_LIMIT`, so a book moved between languages does not collect them without end. */
export function boundedAliases(aliases: string[] | undefined): string[] | undefined {
  return aliases && aliases.length > ALIAS_LIMIT ? aliases.slice(-ALIAS_LIMIT) : aliases;
}

/**
 * Whether this anchor's name is the story's, so it moves with the story into a
 * newer reading or another language. A name the reader chose, and a person the
 * cast names, stay as they are; their other names are only added as aliases.
 */
export function followsStory(anchor: Pick<Anchor, "source" | "castId" | "nameEdited">): boolean {
  return anchor.source === "analysis" && !anchor.castId && !anchor.nameEdited;
}

/** Index current anchors by normalized name, including any past names from
 * renames (first occurrence wins). */
function anchorsByName(anchors: Anchor[]): Map<string, Anchor> {
  const m = new Map<string, Anchor>();
  for (const a of anchors) {
    for (const raw of [a.name, ...(a.aliasNames ?? [])]) {
      const key = normalizeAnchorName(raw);
      if (key && !m.has(key)) m.set(key, a);
    }
  }
  return m;
}

/**
 * Reconcile a freshly-analyzed anchor list against the project's existing
 * anchors, preserving the stable id (and any already-generated image versions)
 * for anchors whose name is unchanged. This is the primary fix for "id drift":
 * it keeps screenplay/illustration references — which point at anchors by id —
 * valid across re-analysis instead of orphaning them behind brand-new ids.
 *
 * Matching also checks `aliasNames`, so an anchor the user renamed still
 * matches the fresh analysis result (which only knows the name as it appears
 * in the story text, i.e. the *old* name) instead of being orphaned behind a
 * newly-minted duplicate. When that happens the user's current name and
 * author-set fields (creative direction, age, existing art, etc.) win over the
 * freshly-analyzed ones, since re-analysis should refresh story-derived facts
 * (description/importance) without discarding the user's customization.
 */
export function reconcileAnchorIds(next: Anchor[], prev: Anchor[]): Anchor[] {
  const prevById = new Map(prev.map((a) => [a.id, a]));
  const prevByName = new Map<string, Anchor[]>();
  const index = (key: string, a: Anchor) => {
    if (!key) return;
    const bucket = prevByName.get(key);
    if (bucket) bucket.push(a);
    else prevByName.set(key, [a]);
  };
  for (const a of prev) {
    index(normalizeAnchorName(a.name), a);
    for (const alias of a.aliasNames ?? []) index(normalizeAnchorName(alias), a);
  }
  const used = new Set<string>();
  const reconciled = next.map((a) => {
    // An id that is already the book's means the reading was shown that subject
    // and said it is the same one, whatever the story calls it now. It counts
    // only for the same kind of subject, and once.
    const named = prevById.get(a.id);
    const claimed = named && !used.has(named.id) && named.type === a.type ? named : undefined;
    let match: Anchor | undefined = claimed;
    if (!match) {
      for (const key of anchorNameKeys(a)) {
        match = (prevByName.get(key) ?? []).find((c) => !used.has(c.id));
        if (match) break;
      }
    }
    if (!match) {
      // An id taken from the book that could not be honoured must not stand twice.
      return named ? { ...a, id: `${a.id}-${Math.random().toString(36).slice(2, 6)}` } : a;
    }
    used.add(match.id);
    // The story's own word for it has changed (another language, a better name):
    // a name the story chose follows, and the old one stays findable.
    const renamed =
      Boolean(claimed) && followsStory(match) && normalizeAnchorName(a.name) !== normalizeAnchorName(match.name);
    // A drawn sheet keeps the age and body it was drawn at: another reading
    // re-guesses an estimate every time, and a guess a year apart would call for a
    // redraw of the sheet, and of every page it is on, that nobody asked for.
    // What the story states outright still counts.
    const drawn = Boolean(match.versions);
    const keepAuthorAge =
      match.ageYears !== undefined &&
      (match.ageSource === "author" ||
        match.ageSource === undefined ||
        (drawn && a.ageSource !== "story"));
    return {
      ...a,
      id: match.id,
      name: renamed ? a.name : match.name,
      aliasNames: boundedAliases(
        renamed
          ? mergeAliasNames(a.name, match.aliasNames, [match.name], a.aliasNames)
          : mergeAliasNames(match.name, match.aliasNames, [a.name], a.aliasNames),
      ),
      ...(match.nameEdited ? { nameEdited: true } : {}),
      source: match.source ?? a.source,
      ...((a.castId ?? match.castId) ? { castId: a.castId ?? match.castId } : {}),
      mode: match.mode,
      include: match.include,
      description: match.descriptionUserEdited
        ? match.description
        : a.lookFromArt
          ? a.description
          : match.versions
            ? match.description
            : a.description,
      descriptionUserEdited: match.descriptionUserEdited,
      lookFromArt: a.lookFromArt ?? match.lookFromArt,
      ...(drawn && match.bodyPlan ? { bodyPlan: match.bodyPlan } : {}),
      ageYears: keepAuthorAge ? match.ageYears : a.ageYears,
      ageSource: keepAuthorAge ? (match.ageSource ?? "author") : a.ageSource,
      userGuidance: match.userGuidance,
      likenessPhoto: match.likenessPhoto,
      sourceArt: match.sourceArt ?? a.sourceArt,
      containedIds: match.containedIds,
      versions: a.versions ?? match.versions,
    };
  });
  // Re-reading the story must never erase references the author added by hand.
  // Legacy unmatched anchors have no source marker, so preserve them too; new
  // analysis-created anchors are explicitly marked and may safely disappear.
  const preserved = prev.filter(
    (a) => !used.has(a.id) && (a.source !== "analysis" || Boolean(a.versions)),
  );
  return [...reconciled, ...preserved];
}

/**
 * Resolve a spread/cover's referenced anchors to *current* anchor ids, healing
 * id drift. For each stored id that still exists we keep it; for a stored id
 * that no longer exists we fall back to the name recorded in the same slot of
 * `anchorNames` and re-match it to a current anchor.
 *
 * Only the stored id list is iterated, so user removals stick — `anchorNames`
 * is a per-slot recovery hint, never a union that could resurrect an anchor the
 * user removed. Legacy data without `anchorNames` simply can't be healed (its
 * surviving ids still resolve normally).
 */
export function effectiveAnchorIds(
  anchors: Anchor[] | undefined,
  ref: { anchorIds: string[]; anchorNames?: string[] },
): string[] {
  const list = anchors ?? [];
  const byId = new Map(list.map((a) => [a.id, a]));
  const byName = anchorsByName(list);
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (id: string | undefined) => {
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  };
  ref.anchorIds.forEach((id, i) => {
    if (byId.has(id)) {
      add(id);
      return;
    }
    const name = ref.anchorNames?.[i];
    if (name) add(byName.get(normalizeAnchorName(name))?.id);
  });
  return out;
}
