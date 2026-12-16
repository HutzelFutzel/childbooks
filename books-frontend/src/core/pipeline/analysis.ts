/**
 * Story analysis: ask the selected text model to extract the subjects
 * (characters, places, objects) that must stay visually consistent across the
 * book. These become "anchors" the user can refine and generate images for.
 */
import { z } from "zod";
// Reads every shipped band rather than only the offered ones, so a book on a
// retired band still names its age in the prompt instead of leaking a raw id.
import { ageBandLabel } from "../config/storyCraftCatalog";
import { getBookLanguage } from "../config/bookLanguages";
import { stripNumericAgeFromDescription } from "../book/anchorDescription";
import { defaultCharacterAge, effectiveCharacterAgeYears } from "../book/characterAge";
import { refineAnalyzedAnchors } from "../book/anchorMerge";
import { acceptedClaims, existingSubjectLines } from "../book/anchorIdentity";
import { anchorNameKeys, mergeAliasNames, normalizeAnchorName } from "../book/anchorRefs";
import { getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
import type { Anchor, AnchorImportance, AnchorType, BodyPlan, BookConfig } from "../types";
import { withRetry } from "./retry";
import { cleanSubtitleIdeas } from "../story/subtitleIdeas";
import { withoutHeading } from "../story/manuscriptShape";
import { briefOf, castPromptLines, namedCast } from "../story/brief";
import { castKindPhrase } from "../story/castKinds";
import { beingFromDescription, bodyPlanOf as castBodyPlan } from "../book/anchorBeing";
import { resolveAgeLlmGuidance } from "../prompts/age";
import { resolvePromptsConfig, type PromptContext } from "../prompts/context";
import { renderTextPrompt } from "../prompts/render";

const anchorItemSchema = z.object({
  name: z.string(),
  type: z.enum(["character", "place", "object"]),
  description: z
    .string()
    .describe(
      "Visible appearance only. For a character, start with the kind of being (a frog, a human child, a toy elephant), then body, colors, and markings. Add clothing only for a human or a clothed animal. A name does not decide the species. Never include a numeric age; age belongs only in ageYears.",
    ),
  importance: z.enum(["high", "medium", "low"]),
  /** Characters only; ignored for places/objects. */
  bodyPlan: z.enum(["bipedal", "quadruped", "avian", "aquatic", "amorphous"]).nullish(),
  /**
   * Characters only. Nullable on purpose: a confidently wrong height is worse
   * than none, so the model is told to omit it rather than guess.
   */
  heightCm: z.number().nullish(),
  /** Characters only; copied from the author's cast brief when available. */
  ageYears: z
    .number()
    .min(0)
    .max(120)
    .nullish()
    .describe(
      "Best visual age in years. Preserve a stated age; otherwise estimate from role, relationships and life-stage clues, or make a sensible target-audience guess.",
    ),
  ageBasis: z
    .enum(["stated", "inferred", "suggested"])
    .nullish()
    .describe(
      "Why ageYears was chosen: stated verbatim, inferred from story clues, or suggested because the story was silent.",
    ),
  /**
   * Other story phrases for this same subject. "Bluey the blue toy elephant"
   * must not become a second row — those words belong here.
   */
  aliasNames: z
    .array(z.string())
    .nullish()
    .describe(
      "Other phrases in the story that refer to this same subject, such as 'the blue toy elephant' for Bluey. Empty when the name is the only label.",
    ),
  /**
   * Objects only: the place this object is built into. A floorboard, a step or
   * a window is part of its room, never a thing of its own: drawn alone on a
   * reference sheet it comes back on every page as a loose plank lying around.
   */
  partOfPlace: z
    .string()
    .nullish()
    .describe(
      "OBJECTS ONLY. When this object is a fixed, built-in part of one of the PLACES you return (a floorboard, a step, a stair, a door, a window, a wall, a tile, a crack, a built-in shelf, a fireplace, a sticker or mark on the floor or wall), that place's exact name. Empty for anything that can be picked up, moved or carried, and for every character and place.",
    ),
  /**
   * Objects only: the story gives, takes off or changes it partway. Such a
   * thing is never folded into its wearer's look, or the hero wears the new
   * slippers on the page before they arrive.
   */
  changesInStory: z
    .boolean()
    .nullish()
    .describe(
      "OBJECTS ONLY. True when the story gives this thing to a character, has them put it on or take it off, lose it, swap it or change it partway (new slippers that arrive one morning, a hat the wind takes). Leave it out for anything a character has from the first page to the last.",
    ),
  /** The id of the existing subject this is, when the book already has it. */
  sameAs: z
    .string()
    .nullish()
    .describe(
      "The id of the entry in the EXISTING SUBJECTS list that is this same person, place or thing, however the story words it now. Empty for a subject that is new, or that only replaces another.",
    ),
});

const embeddingItemSchema = z.object({
  container: z.string(),
  subject: z.string(),
});

export const analysisSchema = z.object({
  summary: z.string(),
  /** A short book title in the story's language. Empty when the model omits it. */
  title: z.string().max(120).nullish(),
  /** Up to three subtitle ideas in the story's language. */
  subtitles: z.array(z.string()).nullish(),
  anchors: z.array(anchorItemSchema),
  embeddings: z.array(embeddingItemSchema).nullish(),
});

/** A private render dependency, still keyed by name until ids are reconciled. */
export interface AnalyzedEmbedding {
  container: string;
  subject: string;
}

export type AnalysisResult = z.infer<typeof analysisSchema>;

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

export interface ArtworkLookHint {
  name: string;
  description: string;
  bodyPlan?: BodyPlan;
}

export interface AnalyzeStoryInput {
  story: string;
  config: BookConfig;
  creds: ProviderCredentials;
  model: string;
  signal?: AbortSignal;
  prompts?: PromptContext;
  /** Appearance already read from uploaded character drawings. */
  artworkLooks?: ArtworkLookHint[];
  /**
   * The book's anchors as they are now. The reading is shown them and says which
   * ones it found again, so a subject the story now words differently (another
   * language, a better name) stays the same subject instead of becoming a new one.
   */
  previousAnchors?: Anchor[];
  /** Recurring things the page plan found in the story that the book has no anchor for. */
  missing?: string[];
}

/**
 * Reject embedding dependencies the model should not have proposed. Characters
 * never contain another visual reference, nesting stays one level deep, and
 * every name must resolve to an extracted anchor.
 */
function validateEmbeddings(
  raw: { container: string; subject: string }[],
  anchors: Anchor[],
): AnalyzedEmbedding[] {
  const byName = new Map<string, Anchor>();
  for (const a of anchors) {
    for (const key of anchorNameKeys(a)) {
      if (!byName.has(key)) byName.set(key, a);
    }
  }

  const out: AnalyzedEmbedding[] = [];
  const seen = new Set<string>();
  // Tracks accepted containment so a second edge can't create a second level.
  const isContained = new Set<string>();
  const isContainer = new Set<string>();

  for (const r of raw) {
    const from = byName.get(normalizeAnchorName(r.container ?? ""));
    const to = byName.get(normalizeAnchorName(r.subject ?? ""));
    if (!from || !to || from.id === to.id) continue;

    // One edge per unordered pair, whichever direction arrives first.
    const key = [from.id, to.id].sort().join("|");
    if (seen.has(key)) continue;

    // A character cannot be a container — its sheet is a turnaround, not a
    // scene. Characters may be embedded in a place/object when the story
    // genuinely calls for a fixed depiction (for example a portrait).
    if (from.type === "character") continue;
    // Depth 2 would mean matching a reference inside a reference.
    if (isContained.has(from.id) || isContainer.has(to.id)) continue;
    isContainer.add(from.id);
    isContained.add(to.id);

    seen.add(key);
    out.push({ container: from.name, subject: to.name });
  }
  return out;
}

/** Run the story analysis and return editable anchors + a short summary. */
export async function analyzeStory(
  input: AnalyzeStoryInput,
): Promise<{
  summary: string;
  title: string;
  subtitles: string[];
  anchors: Anchor[];
  embeddings: AnalyzedEmbedding[];
}> {
  const { story, config, creds, model, signal, prompts, artworkLooks, previousAnchors } = input;
  const provider = getTextProvider(config.textModel!.provider);
  const age = ageBandLabel(config.ageRangeId);
  const existingSubjects = existingSubjectLines(previousAnchors);
  const missingSubjects = (input.missing ?? [])
    .map((name) => name.trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 6)
    .map((name) => `- ${name}`)
    .join("\n");
  const language = getBookLanguage(config.contentLocale);
  const ageTextPrompt = resolveAgeLlmGuidance(config.ageRangeId, config.readingModeId, prompts);
  // Guided and co-written stories may carry facts about real people. Handing
  // them back prevents the model from re-inferring age and appearance.
  const castHints = castPromptLines(briefOf(config));
  const artLooks =
    artworkLooks
      ?.map((look) => `- ${look.name}: ${look.description}`)
      .join("\n") ?? "";
  const artworkNames = namedCast(briefOf(config))
    .filter((member) => (member.sourceArt?.length ?? 0) > 0)
    .map((member) => member.name.trim())
    .filter(Boolean)
    .join(", ");

  const { system, user } = renderTextPrompt(resolvePromptsConfig(prompts), "storyAnalysis", {
    vars: {
      age,
      ageGuidance: ageTextPrompt,
      languageName: language.englishName,
      story: (config.storyBrief?.mode === "own" ? withoutHeading(story) : story).trim(),
      castHints,
      artLooks,
      artworkNames,
      existingSubjects,
      missingSubjects,
    },
    flags: {
      hasExistingSubjects: existingSubjects.length > 0,
      hasMissingSubjects: missingSubjects.length > 0,
      hasCastHints: castHints.length > 0,
      hasArtLooks: artLooks.length > 0,
      hasArtworkNames: artworkNames.length > 0,
    },
  });

  const result = await withRetry(
    () =>
      provider.generateStructured<AnalysisResult>(creds, {
        model,
        schema: analysisSchema,
        schemaName: "story_analysis",
        temperature: 0.3,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        signal,
      }),
    { signal },
  );
  return finishAnalysis(result, { config, artworkLooks, previousAnchors });
}

/** What a reading needs besides the model's answer to turn it into the book's anchors. */
export interface FinishAnalysisInput {
  config: BookConfig;
  artworkLooks?: ArtworkLookHint[];
  previousAnchors?: Anchor[];
}

/**
 * Turn a reading's raw answer into the book's anchors: the cast's own facts
 * (ages, names, artwork) win over the model's, and what the model got wrong
 * about a subject's kind is corrected. Shared by the separate reading and the
 * reading a story draft returns with its words.
 */
export function finishAnalysis(
  reading: AnalysisResult,
  input: FinishAnalysisInput,
): {
  summary: string;
  title: string;
  subtitles: string[];
  anchors: Anchor[];
  embeddings: AnalyzedEmbedding[];
} {
  const { config, artworkLooks, previousAnchors } = input;
  const result = foldPlaceParts(reading);
  const knownAges = new Map(
    namedCast(briefOf(config))
      .filter((member) => member.age !== undefined || member.ageMonths !== undefined)
      .map((member) => [
        normalizeAnchorName(member.name),
        // The same reading as every other path (30 months is 2.5), so a toddler's size agrees everywhere.
        effectiveCharacterAgeYears(member) ?? 0,
      ]),
  );
  const otherPeople = new Set(
    namedCast(briefOf(config))
      .map((member) => normalizeAnchorName(member.name))
      .filter(Boolean),
  );
  // A thing the story gives or takes partway is its own subject, never part of a look.
  const changing = new Set(
    result.anchors.flatMap((a, index) => (a.type === "object" && a.changesInStory ? [index] : [])),
  );
  // The reading's claims that a subject is one the book already has: only those that check out.
  const claims = acceptedClaims(result.anchors, previousAnchors);
  const anchors: Anchor[] = result.anchors.map((a, index) => {
    const claimed = claims[index];
    const isCharacter = a.type === "character";
    // Body plan and height only mean anything for characters; a model that
    // fills them in for a place or object is answering a question we didn't
    // ask, so drop them rather than letting them reach the sheet prompt.
    const height = isCharacter && typeof a.heightCm === "number" ? a.heightCm : undefined;
    const briefAge =
      knownAges.get(normalizeAnchorName(a.name)) ??
      (a.aliasNames ?? [])
        .map((alias) => knownAges.get(normalizeAnchorName(alias)))
        .find((age): age is number => typeof age === "number");
    const reportedAge =
      isCharacter && typeof briefAge === "number"
        ? briefAge
        : isCharacter && typeof a.ageYears === "number"
          ? a.ageYears
          : undefined;
    // A reading that left a character's body out still opened its description with what it is
    // ("A small grey cat…"): an animal is not stored upright with a child's age.
    const bodyPlan = isCharacter ? (a.bodyPlan ?? beingFromDescription(a.description)?.bodyPlan) : undefined;
    const characterAge = isCharacter
      ? (reportedAge ?? defaultCharacterAge({ ...a, bodyPlan }, config.ageRangeId))
      : undefined;
    const ageSource =
      typeof briefAge === "number"
        ? "author"
        : typeof a.ageYears === "number" && a.ageBasis === "stated"
          ? "story"
          : "suggested";
    // Another named person is never an alias: "Amanda" on Arthur's row would
    // fold his twin sister into him.
    const aliasNames = mergeAliasNames(
      a.name,
      isCharacter
        ? (a.aliasNames ?? []).filter((alias) => {
            const key = normalizeAnchorName(alias);
            return key === normalizeAnchorName(a.name) || !otherPeople.has(key);
          })
        : (a.aliasNames ?? undefined),
    );
    return {
      id: claimed?.id ?? uid(),
      name: a.name,
      source: "analysis",
      // A person the cast names stays that person when the story words them differently.
      ...(claimed?.castId ? { castId: claimed.castId } : {}),
      type: a.type as AnchorType,
      description: isCharacter
        ? stripNumericAgeFromDescription(a.description)
        : a.description,
      importance: a.importance as AnchorImportance,
      mode: "creative",
      include: true,
      ...(aliasNames ? { aliasNames } : {}),
      ...(characterAge !== undefined ? { ageYears: characterAge, ageSource } : {}),
      ...(bodyPlan ? { bodyPlan } : {}),
      ...(height && height > 0 ? { heightCm: Math.round(height) } : {}),
    } satisfies Anchor;
  });

  const fromCast = namedCast(briefOf(config))
    .filter((member) => member.lookFromArt?.trim())
    .map((member) => ({
      name: member.name,
      description: member.lookFromArt!.trim(),
    }));
  const looks = artworkLooks?.length ? artworkLooks : fromCast;
  const keptApart = anchors.filter((a, index) => changing.has(index) && a.importance !== "low");
  const refined = [...refineAnalyzedAnchors(anchors.filter((_, index) => !changing.has(index))), ...keptApart];
  const withCast = applyArtworkLooksToAnchors(
    attachCastArtToAnchors(
      linkAnchorsToCast(injectNamedCastAnchors(refined, config, previousAnchors), config, previousAnchors),
      config,
    ),
    looks,
  );

  const title = (result.title ?? "").replace(/^["“”']+|["“”']+$/g, "").replace(/\s+/g, " ").trim();
  return {
    summary: result.summary,
    title,
    subtitles: cleanSubtitleIdeas(result.subtitles ?? [], title),
    anchors: withCast,
    embeddings: validateEmbeddings(result.embeddings ?? [], withCast),
  };
}

/**
 * A reading's objects that are built into one of its places (the squeaky
 * floorboard of the hallway, the front step of the house) folded into that
 * place. A part of a room is drawn as part of the room: given a reference sheet
 * of its own it is drawn alone on white, and every page then puts a loose
 * plank on the floor, the one thing the page is told to match exactly. The
 * place's description gains the part, so the page plan still knows it and the
 * pictures show it where it belongs.
 */
export function foldPlaceParts(result: AnalysisResult): AnalysisResult {
  const places = new Map<string, number>();
  result.anchors.forEach((a, i) => {
    if (a.type !== "place") return;
    for (const name of [a.name, ...(a.aliasNames ?? [])]) {
      const key = normalizeAnchorName(name);
      if (key && !places.has(key)) places.set(key, i);
    }
  });
  if (places.size === 0) return result;
  const placeRows = [...new Set(places.values())];
  const parts = new Map<number, typeof result.anchors>();
  const folded = new Set<number>();
  result.anchors.forEach((a, i) => {
    if (a.type !== "object" || a.changesInStory) return;
    const named = a.partOfPlace?.trim() ? places.get(normalizeAnchorName(a.partOfPlace)) : undefined;
    const at = named ?? (isBuiltInPart(a) ? placeHolding(a, result.anchors, placeRows) : undefined);
    if (at === undefined) return;
    parts.set(at, [...(parts.get(at) ?? []), a]);
    folded.add(i);
  });
  if (folded.size === 0) return result;
  const foldedNames = new Set(
    [...folded].flatMap((i) => [result.anchors[i]!.name, ...(result.anchors[i]!.aliasNames ?? [])].map(normalizeAnchorName)),
  );
  const anchors = result.anchors.flatMap((a, i) => {
    if (folded.has(i)) return [];
    const own = parts.get(i);
    if (!own) return [a];
    return [{ ...a, description: withPlaceParts(a.description, own) }];
  });
  const embeddings = (result.embeddings ?? []).filter(
    (e) => !foldedNames.has(normalizeAnchorName(e.subject)) && !foldedNames.has(normalizeAnchorName(e.container)),
  );
  return { ...result, anchors, embeddings };
}

/**
 * What a room or a house is built of, in the words the reading writes its
 * (always English) descriptions in. The backup for a reading that does not say
 * `partOfPlace`: an object whose name or description is one of these is a part
 * of a place, whatever the model answered. Deliberately short: a thing a child
 * can carry is never on it, and neither is a word like "board" or "shelf" that
 * is as often a loose thing as a built-in one.
 */
const BUILT_IN_PARTS = new Set([
  "floorboard", "floor", "step", "doorstep", "stair", "staircase", "stairway", "stairwell", "banister", "railing",
  "door", "doorway", "doorframe", "threshold", "window", "windowsill", "windowpane", "skylight",
  "wall", "ceiling", "tile", "fireplace", "hearth", "mantelpiece", "chimney", "beam", "rafter",
  "crack", "archway", "alcove", "baseboard",
]);

/**
 * The words a noun phrase can be about: the last word of each comma-separated
 * part of its opening. "A long, narrow wooden floorboard with a star" can be
 * about a floorboard; "a floor lamp" is about a lamp, never a floor.
 */
function headNouns(phrase: string): string[] {
  const opening = phrase
    .toLowerCase()
    .split(/[.;:!?(]|\s(?:with|that|which|where|on|in|of|from|near|beside|by|under|at|as|like|than)\s/)[0] ?? "";
  return opening.split(",").flatMap((part) => {
    const words = part.replace(/[^a-z\s'-]/g, " ").trim().split(/\s+/).filter(Boolean);
    const last = (words[words.length - 1] ?? "").replace(/'s$/, "");
    return last ? [last === "skirting" ? "baseboard" : last] : [];
  });
}

function isPartWord(word: string): boolean {
  return BUILT_IN_PARTS.has(word) || (word.endsWith("s") && BUILT_IN_PARTS.has(word.slice(0, -1)));
}

/** An object the reading describes as a part of a building, by its name or the start of its description. */
function isBuiltInPart(a: { name: string; description: string }): boolean {
  return [...headNouns(a.name), ...headNouns(a.description)].some(isPartWord);
}

/**
 * The place a built-in part belongs to: the only place there is, or the one
 * place whose description names it. Several places and no clear owner: none,
 * so the object is left as it was rather than given to the wrong room.
 */
function placeHolding(
  a: { name: string; aliasNames?: string[] | null },
  anchors: AnalysisResult["anchors"],
  placeRows: number[],
): number | undefined {
  if (placeRows.length === 1) return placeRows[0];
  const names = [a.name, ...(a.aliasNames ?? [])]
    .map((n) => n.toLowerCase().replace(/^(the|a|an)\s+/, "").trim())
    .filter((n) => n.length >= 3);
  const owners = placeRows.filter((row) => {
    const text = anchors[row]!.description.toLowerCase();
    return names.some((n) => text.includes(n));
  });
  return owners.length === 1 ? owners[0] : undefined;
}

/** A place's description with its built-in parts said before its layout, which stays last. */
function withPlaceParts(description: string, parts: { name: string; description: string; aliasNames?: string[] | null }[]): string {
  const said = parts
    .map((p) => {
      const also = (p.aliasNames ?? []).filter((n) => normalizeAnchorName(n) !== normalizeAnchorName(p.name));
      const look = p.description.trim().replace(/\.$/, "");
      return `${p.name}${also.length > 0 ? ` (also called ${also.join(", ")})` : ""} is a fixed part of this place, never a loose thing: ${look}.`;
    })
    .join(" ");
  const at = description.search(/\blayout\s*:/i);
  if (at < 0) return `${description.trim()} ${said}`.trim();
  return `${description.slice(0, at).trim()} ${said} ${description.slice(at).trim()}`.trim();
}

/**
 * Every name a cast member goes by: their own, and any the book already knows
 * them by (an earlier reading's anchor linked to them), so a person the story
 * now words differently is still found as that person.
 */
function castNameKeys(people: { id: string; name: string }[], previous: Anchor[] | undefined): Map<string, Set<string>> {
  const keys = new Map<string, Set<string>>();
  for (const member of people) {
    const own = new Set<string>();
    const key = normalizeAnchorName(member.name);
    if (key) own.add(key);
    for (const anchor of previous ?? []) {
      if (anchor.castId === member.id) for (const alias of anchorNameKeys(anchor)) own.add(alias);
    }
    keys.set(member.id, own);
  }
  return keys;
}

/**
 * Tie each character to the cast member they are, by id, so the approved
 * portrait is found again however the story spells the name. A character
 * already tied to someone still in the cast keeps that tie.
 */
export function linkAnchorsToCast(anchors: Anchor[], config: BookConfig, previous?: Anchor[]): Anchor[] {
  const people = namedCast(briefOf(config));
  if (people.length === 0) return anchors;
  const keysOf = castNameKeys(people, previous);
  const byName = new Map<string, string>();
  for (const member of people) {
    for (const key of keysOf.get(member.id) ?? []) {
      if (!byName.has(key)) byName.set(key, member.id);
    }
  }
  return anchors.map((anchor) => {
    if (anchor.type !== "character") return anchor;
    if (anchor.castId && people.some((member) => member.id === anchor.castId)) return anchor;
    const castId = anchorNameKeys(anchor)
      .map((key) => byName.get(key))
      .find(Boolean);
    return castId ? { ...anchor, castId } : anchor;
  });
}

function attachCastArtToAnchors(anchors: Anchor[], config: BookConfig): Anchor[] {
  const byName = new Map(
    namedCast(briefOf(config))
      .filter((member) => member.sourceArt?.length)
      .map((member) => [normalizeAnchorName(member.name), member] as const),
  );
  if (byName.size === 0) return anchors;
  return anchors.map((anchor) => {
    if (anchor.type !== "character") return anchor;
    const member = anchorNameKeys(anchor)
      .map((key) => byName.get(key))
      .find((entry) => entry?.sourceArt?.length);
    if (!member?.sourceArt?.length) return anchor;
    return {
      ...anchor,
      sourceArt: anchor.sourceArt?.length ? anchor.sourceArt : member.sourceArt,
      lookFromArt: anchor.lookFromArt ?? member.lookFromArt,
    };
  });
}

function applyArtworkLooksToAnchors(
  anchors: Anchor[],
  looks: ArtworkLookHint[] | undefined,
): Anchor[] {
  if (!looks?.length) return anchors;
  const byName = new Map<string, ArtworkLookHint>();
  for (const look of looks) {
    const key = normalizeAnchorName(look.name);
    if (key) byName.set(key, look);
  }
  if (byName.size === 0) return anchors;
  return anchors.map((anchor) => {
    if (anchor.type !== "character") return anchor;
    const look = anchorNameKeys(anchor)
      .map((key) => byName.get(key))
      .find(Boolean);
    if (!look) return anchor;
    return {
      ...anchor,
      lookFromArt: look.description,
      ...(anchor.descriptionUserEdited
        ? {}
        : {
            description: stripNumericAgeFromDescription(look.description),
            ...(look.bodyPlan ? { bodyPlan: look.bodyPlan } : {}),
          }),
    };
  });
}

/**
 * Named people from the story cast must appear in the analysis list — otherwise
 * the screenplay never puts them on a page. The model is asked to include them;
 * this is the belt-and-suspenders copy if it still omits someone.
 */
export function injectNamedCastAnchors(
  anchors: Anchor[],
  config: BookConfig,
  previous?: Anchor[],
  /** Everyone in the cast, when `config` holds only some of them. */
  wholeCast?: readonly { name: string }[],
): Anchor[] {
  const people = namedCast(briefOf(config));
  if (people.length === 0) return anchors;
  const castKeys = new Set([...(wholeCast ?? people)].map((member) => normalizeAnchorName(member.name)).filter(Boolean));
  const characters = anchors.filter((anchor) => anchor.type === "character");
  // A person listed as another's alias ("Luca", also known as "Nile") is not a character of their own.
  const existing = new Set(characters.flatMap((anchor) => characterKeysFor(anchor, castKeys)));
  const linked = new Set(characters.map((anchor) => anchor.castId).filter(Boolean));
  const keysOf = castNameKeys(people, previous);
  const extra: Anchor[] = [];
  for (const member of people) {
    const name = member.name.trim();
    const key = normalizeAnchorName(name);
    if (!key) continue;
    // Already there: under their own name, under a name the book knows them by, or as the person the cast says.
    if (linked.has(member.id) || [...(keysOf.get(member.id) ?? [])].some((known) => existing.has(known))) continue;
    const look = member.lookFromArt?.trim();
    const note = [castKindPhrase(member), member.role?.trim(), member.note?.trim()].filter(Boolean).join(". ");
    const description = look || note || `${name}, as named by the author.`;
    // A pet the cast names is built like one ("a dog" walks on four legs) even when the cast never said how.
    const bodyPlan = castBodyPlan(member);
    const ageYears =
      typeof member.age === "number" ? member.age : defaultCharacterAge({ name, description, bodyPlan }, config.ageRangeId);
    extra.push({
      id: uid(),
      name,
      source: "user",
      type: "character",
      description,
      ...(look ? { lookFromArt: look } : {}),
      ...(member.sourceArt?.length ? { sourceArt: member.sourceArt } : {}),
      importance: "high",
      mode: "creative",
      include: true,
      ageYears,
      ageSource: typeof member.age === "number" ? "author" : "suggested",
      // A pet or a bird named only in the cast must not be sized like a child.
      ...(bodyPlan && bodyPlan !== "bipedal" ? { bodyPlan } : {}),
    });
    existing.add(key);
  }
  if (extra.length === 0) return anchors;
  // The new character owns their name: an earlier row that carried it as an alias lets it go.
  const added = new Set(extra.map((anchor) => normalizeAnchorName(anchor.name)));
  const released = anchors.map((anchor) => {
    if (anchor.type !== "character" || !anchor.aliasNames?.some((alias) => added.has(normalizeAnchorName(alias)))) return anchor;
    const own = normalizeAnchorName(anchor.name);
    const aliasNames = anchor.aliasNames.filter((alias) => {
      const key = normalizeAnchorName(alias);
      return key === own || !added.has(key);
    });
    return { ...anchor, aliasNames: aliasNames.length > 0 ? aliasNames : undefined };
  });
  return [...released, ...extra];
}

/**
 * The names a character answers to, for deciding whether a cast member already has one.
 * A character that is already a cast member under their own name does not also stand for another
 * cast member through an alias; a story word for someone ("Mama" for Anne) still does.
 */
export function characterKeysFor(anchor: Pick<Anchor, "name" | "aliasNames">, castKeys: ReadonlySet<string>): string[] {
  const own = normalizeAnchorName(anchor.name);
  if (!castKeys.has(own)) return anchorNameKeys(anchor);
  return anchorNameKeys(anchor).filter((key) => key === own || !castKeys.has(key));
}

export interface GenerateAnchorDescriptionInput {
  story: string;
  config: BookConfig;
  creds: ProviderCredentials;
  model: string;
  name: string;
  type: AnchorType;
  /** Other known subjects, so names and visual descriptions stay consistent. */
  existingAnchors: { name: string; type: AnchorType; description: string }[];
  signal?: AbortSignal;
  prompts?: PromptContext;
}

/**
 * Suggest a single anchor's visual description from the story (used by the
 * "Suggest from story" button when a user adds a new character/place/object).
 */
export async function generateAnchorDescription(
  input: GenerateAnchorDescriptionInput,
): Promise<string> {
  const { story, config, creds, model, name, type, existingAnchors, signal, prompts } = input;
  const provider = getTextProvider(config.textModel!.provider);
  const age = ageBandLabel(config.ageRangeId);
  const language = getBookLanguage(config.contentLocale);
  const ageTextPrompt = resolveAgeLlmGuidance(config.ageRangeId, config.readingModeId, prompts);

  const others =
    existingAnchors
      .filter((a) => a.name.trim())
      .map((a) => `- ${a.name} [${a.type}]: ${a.description}`)
      .join("\n") || "(none)";

  const { system, user } = renderTextPrompt(resolvePromptsConfig(prompts), "anchorDescription", {
    vars: {
      type,
      name,
      age,
      ageGuidance: ageTextPrompt,
      languageName: language.englishName,
      others,
      story: story.trim(),
    },
  });

  const res = await withRetry(
    () =>
      provider.generateText(creds, {
        model,
        temperature: 0.4,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        signal,
      }),
    { signal },
  );
  const description = res.text.trim();
  return type === "character"
    ? stripNumericAgeFromDescription(description)
    : description;
}

/** A reading of a story, as the book takes it. */
export type StoryReading = Awaited<ReturnType<typeof analyzeStory>>;

/**
 * Whether a story draft can return the reading with its words. A cast member
 * with uploaded drawings needs those drawings looked at first (the separate
 * reading does that), so such a book is still read on its own.
 */
export function readsFactsWithDraft(config: BookConfig): boolean {
  return !namedCast(briefOf(config)).some((member) => (member.sourceArt?.length ?? 0) > 0);
}

