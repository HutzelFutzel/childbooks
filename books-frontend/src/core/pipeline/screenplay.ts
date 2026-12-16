/**
 * Screenplay generation: turns the story + chosen options + anchors into a
 * page-by-page plan (text, illustration brief, layout note, anchors used).
 *
 * The model proposes the plan; the code reads it before it is believed. The
 * pages must carry the author's words, a name must resolve to exactly one
 * person, a picture holds as many figures as the age band allows, and a
 * double-page spread must not start on a right-hand page. What fails is sent
 * back once as a request to fix those pages and nothing else, and when the
 * words themselves still do not match, the story is cut into pages in code and
 * the model only writes the pictures for them.
 */
import { wordsPerPageFor } from "../book/languageLayout";
import { crowdedPages, fitCut, pageTextRoom } from "../book/pageRoom";
import type { TypographyConfig } from "../config/typography";
import type { LayoutsConfig } from "../config/layouts";
import { bookLanguagesOf } from "../book/bookLanguages";
import { z } from "zod";
import { GRAPHICS_DENSITY, SPREAD_USAGE, TEXT_HANDLING, TEXT_PLACEMENT } from "../config/options";
import { getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
import { SET_VIEWS, SHOT_ANGLES, SHOT_SIZES, type Anchor, type BookConfig, type ScreenplayDoc, type ScreenplaySpread, type SideStory } from "../types";
import { visualDescription } from "../book/anchorDescription";
import { looksFromPicture, namesOf, withoutLookAsides } from "../book/pictureLook";
import { castKindPhrase } from "../story/castKinds";
import { anchorNameKeys, effectiveAnchorIds, normalizeAnchorName } from "../book/anchorRefs";
import { getBookLayout } from "../book/layouts";
import { getBookLanguage } from "../config/bookLanguages";
import { optionsGuidance } from "../config/storyCraft";
import { fixPagination, fitSpreadsToPages } from "./pagination";
import { readManuscript, splitGuidance, storyForPages } from "../story/manuscriptShape";
import { restoreModelLineBreaks } from "../story/lineBreaks";
import { withoutStyleAsides } from "../book/styleRequest";
import { briefOf, namedHeroes } from "../story/brief";
import { withRetry } from "./retry";
import { resolveAudienceOverlays, type AudienceOverlays } from "../prompts/audience";
import { resolveStoryCraftFor } from "../prompts/story";
import { readingModeLabel } from "../config/readingModes";
import { resolvePromptsConfig, type PromptContext } from "../prompts/context";
import { renderTextPrompt } from "../prompts/render";
import { coverConceptPlanText, type CoverDesign } from "../book/coverConcepts";
import {
  completeScreenplayCast,
  inspectScreenplay,
  wordlessAllowance,
  type NameIssue,
  type ScreenplayCheck,
} from "./screenplayCheck";
import {
  atomsOf,
  numberedAtoms,
  sanitizeTies,
  sanitizeTurns,
  splitStoryIntoPages,
  tiesAcrossTurns,
  TIE_SPAN_MAX,
  TURN_SPAN_MAX,
  type Tie,
  type Turn,
} from "./screenplayCuts";
import { verseBlocks } from "./screenplayText";

const spreadSchema = z.object({
  kind: z.enum(["single", "spread"]),
  text: z.string(),
  illustration: z.string(),
  layoutNote: z.string(),
  continuity: z.string(),
  wardrobe: z.array(z.object({ anchor: z.string(), outfit: z.string() })),
  wordless: z.boolean(),
  anchors: z.array(z.string()),
  // Required but nullable, never optional: one optional field anywhere turns
  // OpenAI's strict structured output off for the whole plan, and the answer's
  // shape is then no longer guaranteed.
  /** Named by the page's words but not in its picture. */
  offstage: z.array(z.string()).nullable(),
  /** In the picture only in part (a tail under the blanket). */
  hints: z.array(z.object({ anchor: z.string(), hint: z.string() })).nullable(),
  /** The camera: how much of the scene, and from what height. */
  shot: z.enum(SHOT_SIZES),
  angle: z.enum(SHOT_ANGLES),
  /** Which way the camera faces in the page's place, as its reference sheet draws it. */
  view: z.enum(SET_VIEWS),
  /** What the picture shows that the words do not say. */
  adds: z.string(),
  /** What the book's side story does in this picture; empty where it does not show. */
  sideStep: z.string(),
});

const coverSchema = z.object({
  title: z.string(),
  subtitle: z.string(),
  illustration: z.string(),
  anchors: z.array(z.string()),
});

/** Exported for the check that it stays strict on OpenAI (scripts/screenplay-invariants.ts). */
export const screenplaySchema = z.object({
  notes: z.string(),
  frontCover: coverSchema,
  backCover: coverSchema,
  spineText: z.string(),
  spreads: z.array(spreadSchema),
  /** Recurring things the story has that the ANCHORS list does not. Nullable, not optional: see `offstage`. */
  unlisted: z.array(z.string()).nullable(),
  /** The small story the pictures tell on their own; null when the book has none. */
  sideStory: z.object({ look: z.string(), arc: z.string() }).nullable(),
});

/** The most unlisted things kept; a plan that finds more than this is not reading the list. */
const UNLISTED_MAX = 5;

type RawScreenplay = z.infer<typeof screenplaySchema>;
type RawSpread = z.infer<typeof spreadSchema>;

/**
 * Only the pages a cut changed, for a cut that keeps the others. Exported for
 * the check that it stays strict on OpenAI (scripts/screenplay-invariants.ts).
 */
export const screenplayPagesSchema = z.object({ spreads: z.array(spreadSchema) });

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

function label<T extends { id: string; label: string }>(
  list: T[],
  id: string,
): string {
  return list.find((x) => x.id === id)?.label ?? id;
}

function describeConfig(config: BookConfig, overlays: AudienceOverlays): string {
  const layout = getBookLayout(config.layoutId).label;
  const hasModes = overlays.profile.readingModes.length > 0;
  return [
    `Age range: ${overlays.profile.label}.`,
    ...(hasModes && config.readingModeId
      ? [`Reading mode: ${readingModeLabel(config.readingModeId)}.`]
      : []),
    // Book size is intentionally omitted: the physical trim is chosen later, in
    // the Design step, and doesn't meaningfully steer text pacing. Keeping it
    // out lets size be decided after the screenplay without a stale hint.
    `Graphics density: ${label(GRAPHICS_DENSITY, config.graphicsDensity)}.`,
    `Spread usage: ${label(SPREAD_USAGE, config.spreadUsage)}.`,
    `Text handling: ${label(TEXT_HANDLING, config.textHandling)}.`,
    `Text placement: ${label(TEXT_PLACEMENT, config.textPlacement)}.`,
    `Layout: ${layout}.`,
    ...(config.storyBrief?.pictureNotes?.trim()
      ? [
          `Author's notes for the illustrations (show these in the pictures; never print them): ${config.storyBrief.pictureNotes.trim()}`,
        ]
      : []),
  ].join("\n");
}

function describeReader(config: BookConfig, overlays: AudienceOverlays): string {
  const mode =
    overlays.profile.readingModes.length > 0 && config.readingModeId
      ? ` Reading mode: ${readingModeLabel(config.readingModeId)}.`
      : "";
  return `Age range: ${overlays.profile.label}.${mode}`;
}

/**
 * What a character drawn from their own picture is, without a look: the kind
 * of being (a dog is staged as a dog) and the age. Their hair, face and clothes
 * are in the picture, so none are written here for a brief to copy.
 */
function pictureCharacterLine(a: Anchor, config: BookConfig): string {
  const member = a.castId ? briefOf(config).cast?.find((m) => m.id === a.castId) : undefined;
  const kind = member ? castKindPhrase(member) : "";
  const body = !kind && a.bodyPlan && a.bodyPlan !== "bipedal" ? `a ${a.bodyPlan} being` : "";
  const age = a.ageYears !== undefined ? `${a.ageYears} years old` : "";
  const what = [kind || body, age].filter(Boolean).join(", ");
  return `${what ? `${what}; ` : ""}drawn from their own picture.`;
}

function describeAnchors(anchors: Anchor[], config: BookConfig): string {
  if (anchors.length === 0) return "(none)";
  return anchors
    .map((a) => {
      const look = a.lookFromArt?.trim();
      const description = looksFromPicture(a)
        ? pictureCharacterLine(a, config)
        : visualDescription(a.name, look || a.description);
      const fromArt = a.sourceArt?.length && !looksFromPicture(a)
        ? " Match the author's drawing; the name is a label only."
        : "";
      const also = (a.aliasNames ?? []).map((alias) => alias.trim()).filter(Boolean);
      return `- ${a.name} [${a.type}]${also.length > 0 ? ` (also called: ${also.join("; ")})` : ""}: ${description}${fromArt}`;
    })
    .join("\n");
}

/**
 * What the page plan reads. The author's own words are laid out as written:
 * only split across pages, never reworded. That holds for a story the parent
 * wrote, and for one the app wrote with them in the chat, because the parent
 * read it and said yes: a book that prints a different story than the one they
 * approved is wrong however well it reads. Only a book made without a brief
 * (the studio) keeps its text-handling choice. Their title lines go on the
 * cover, not on page 1, and the pages or sections they marked stay theirs.
 */
export function pagePlanInput(input: BookConfig): {
  config: BookConfig;
  story: string;
  splitNote: string;
  /** The words are printed exactly as written. */
  exact: boolean;
} {
  const own = input.storyBrief?.mode === "own";
  const exact = own || Boolean(input.storyBrief) || input.textHandling === "exact";
  const config: BookConfig = exact ? { ...input, textHandling: "exact" } : input;
  const manuscript = readManuscript(config.storyText, { heading: own });
  return { config, story: storyForPages(manuscript), splitNote: splitGuidance(manuscript), exact };
}

export interface GenerateScreenplayInput {
  config: BookConfig;
  anchors: Anchor[];
  creds: ProviderCredentials;
  model: string;
  /** Optional refinement instruction applied to a previous screenplay. */
  edit?: string;
  previous?: ScreenplayDoc;
  signal?: AbortSignal;
  /** Admin prompt overlays (age writing guidance). */
  prompts?: PromptContext;
  /**
   * Read the finished plan a second time for pictures that are unfit for the
   * age, invent someone or contradict their page, and have those fixed. One
   * more model call, so it is asked for, and never on a requested revision.
   */
  review?: boolean;
  /**
   * Have a model mark the lines that belong together (rhymes, refrains, repeated
   * patterns), so a page turn is kept out of them. One short call, made while
   * the plan is being written, so it adds no waiting; skipped for a revision or
   * when the words may be changed. Without it only the text's own structure
   * (stanzas, a sentence over a line break) is read.
   */
  findTies?: boolean;
  /**
   * The admin's type sizes and text widths, so the plan knows how much a
   * page's text box holds (`pageTextRoom`). Without them the shipped defaults
   * are assumed.
   */
  pageRoom?: { typography?: TypographyConfig | null; layouts?: LayoutsConfig | null; fontFamily?: string | null };
  /**
   * The cover design the covers are planned around (`pickCoverDesign`). A
   * revision without one keeps the design the previous plan had; a plan
   * without either is written the plain way.
   */
  coverDesign?: CoverDesign | null;
}

const tiesSchema = z.object({
  ties: z.array(z.object({ a: z.number(), b: z.number(), kind: z.string() })),
  /** Nullable, not optional, to stay strict on OpenAI; a prompt override saved before turns may not ask for them. */
  turns: z.array(z.object({ setup: z.number(), reveal: z.number() })).nullable(),
});

/** How long the ties may take; a plan never waits longer for them. */
const TIES_MAX_MS = 45_000;

const reviewSchema = z.object({
  issues: z.array(
    z.object({
      page: z.number().int(),
      kind: z.enum(["age", "invented", "contradiction", "crowded", "flat"]),
      problem: z.string(),
      fix: z.string(),
    }),
  ),
});

const REVIEW_MAX_ISSUES = 5;

/**
 * Everything one generation may spend, under the worker's four-minute attempt
 * with room left to save the plan. A call that is not done by then is given up:
 * an improvement is dropped and the plan it would have improved stands.
 */
const GENERATION_BUDGET_MS = 225_000;

/** The caller's signal, or sooner: tripped at `deadlineAt`. */
function signalUntil(parent: AbortSignal | undefined, deadlineAt: number): AbortSignal {
  const remaining = deadlineAt - Date.now();
  const timeout = remaining > 0 ? AbortSignal.timeout(remaining) : AbortSignal.abort("The plan's time is up");
  return parent ? AbortSignal.any([parent, timeout]) : timeout;
}

/**
 * How long into a generation another model call may still start. A task has
 * four minutes; a call takes up to about a minute, so a repair may begin in
 * the first minute and a re-cut of the pages in the first three. A full call
 * also starts only when one as long as the first plan took still fits in
 * {@link GENERATION_BUDGET_MS}: a long story can take two minutes or more.
 */
const REPAIR_MAY_START_MS = 100_000;
const RECUT_MAY_START_MS = 170_000;
/** The review is a short call; the fix it asks for is a full one. */
const REVIEW_MAY_START_MS = 110_000;
const REVIEW_FIX_MAY_START_MS = 160_000;

/** The plan as the reviewer reads it: one block per page. */
function planTextOf(doc: ScreenplayDoc, included: Anchor[]): string {
  const nameOf = (id: string) => included.find((a) => a.id === id)?.name ?? "";
  const side = doc.sideStory ? `Side story (pictures only): ${doc.sideStory.look}. ${doc.sideStory.arc}\n\n` : "";
  return side + doc.spreads
    .map((s, i) =>
      [
        `Page ${i + 1} (${s.kind})`,
        `Words: ${s.wordless || !s.text.trim() ? "(none)" : s.text.replace(/\n+/g, " / ")}`,
        `Picture: ${s.illustration}`,
        ...(s.shot ? [`Camera: ${s.shot.size} shot, ${s.shot.angle === "eye" ? "at eye height" : s.shot.angle === "low" ? "looking up" : "looking down"}${s.view ? (s.view === "above" ? ", looking down on the place" : s.view === "main" ? ", on the whole place" : `, on the ${s.view} part of the place`) : ""}`] : []),
        ...(s.adds ? [`What the picture adds: ${s.adds}`] : []),
        ...(s.sideStep ? [`Side story here: ${s.sideStep}`] : []),
        `People and places: ${s.anchorIds.map(nameOf).filter(Boolean).join(", ") || "(none)"}`,
        ...((s.hints ?? []).length > 0 ? [`Shown only in part: ${s.hints!.map((h) => `${nameOf(h.anchorId)} (${h.hint})`).join("; ")}`] : []),
        ...((s.offstageIds ?? []).length > 0 ? [`Named but not in the picture: ${s.offstageIds!.map(nameOf).filter(Boolean).join(", ")}`] : []),
      ].join("\n"),
    )
    .join("\n\n");
}

/** The plan as the model reads it back in a revision or a repair. */
function previousJsonOf(doc: ScreenplayDoc, included: Anchor[]): string {
  const nameOf = (id: string) => included.find((a) => a.id === id)?.name;
  // A plan written before the pictures existed spelled their looks out; read back as it was, it would be copied.
  const pictured = namesOf(included.filter(looksFromPicture));
  const brief = (text: string) => withoutLookAsides(text, pictured);
  return JSON.stringify(
    {
      notes: doc.notes,
      frontCover: doc.frontCover && { ...doc.frontCover, illustration: brief(doc.frontCover.illustration) },
      backCover: doc.backCover && { ...doc.backCover, illustration: brief(doc.backCover.illustration) },
      spineText: doc.spine?.text ?? "",
      spreads: doc.spreads.map((s) => ({
        kind: s.kind,
        text: s.text,
        illustration: brief(s.illustration),
        layoutNote: s.layoutNote,
        continuity: s.continuity ?? "",
        wardrobe: (s.wardrobe ?? []).map((w) => ({ anchor: nameOf(w.anchorId) ?? "", outfit: w.outfit })),
        wordless: Boolean(s.wordless),
        anchors: effectiveAnchorIds(included, s)
          .map((id) => nameOf(id))
          .filter(Boolean),
        offstage: (s.offstageIds ?? []).map((id) => nameOf(id)).filter(Boolean),
        hints: (s.hints ?? []).flatMap((h) => (nameOf(h.anchorId) ? [{ anchor: nameOf(h.anchorId)!, hint: h.hint }] : [])),
        shot: s.shot?.size ?? "medium",
        angle: s.shot?.angle ?? "eye",
        view: s.view ?? "main",
        adds: s.adds ?? "",
        sideStep: s.sideStep ?? "",
      })),
      sideStory: doc.sideStory ?? null,
    },
    null,
    2,
  );
}

export async function generateScreenplay(
  input: GenerateScreenplayInput,
): Promise<ScreenplayDoc> {
  const startedAt = Date.now();
  const { anchors, creds, model, edit, previous, signal, prompts } = input;
  const coverDesign = input.coverDesign ?? coverDesignOf(previous);
  const coverConcept = coverConceptPlanText(coverDesign);
  const { config, story, splitNote, exact } = pagePlanInput(input.config);
  const provider = getTextProvider(config.textModel!.provider);
  const included = anchors.filter((a) => a.include);
  const language = getBookLanguage(config.contentLocale);
  const brief = briefOf(config);
  const heroNames = namedHeroes(brief);

  const spreadGuidance =
    config.spreadUsage === "single"
      ? "Use only single pages (kind = 'single')."
      : config.spreadUsage === "double"
        ? "Use double-page spreads (kind = 'spread') for the illustrations."
        : "Mix single pages and double-page spreads for good pacing.";

  const textGuidance = [
    exact
      ? "Keep the author's wording EXACTLY as written; only split it across pages. Do not rewrite. Every word of the story is on exactly one page, in order, and nothing else is added to a page's text."
      : "You may adapt and tighten the wording to suit the age range and reading rhythm.",
    splitNote,
  ]
    .filter(Boolean)
    .join(" ");

  const placementGuidance = getBookLayout(config.layoutId).screenplayGuidance;

  // The SCREENPLAY channel, not the story one: page structure, visual
  // storytelling and pacing, without the prose rules the drafting model already
  // applied. Pagination is also the only stage where per-page density can be
  // stated at all, which is why the numbers ride along here.
  const overlays = resolveAudienceOverlays(config.ageRangeId, config.readingModeId, prompts, {
    wordFactor: language.wordCountFactor,
    hasPageTarget: Boolean(config.pageTarget),
  });
  const { profile } = overlays;

  // The book's chosen style (rhyme, refrain, cumulative…) was applied when the
  // story was written. The plan only needs to know it so it keeps it whole.
  const craft = resolveStoryCraftFor(config.ageRangeId, prompts);
  const deviceGuidance = optionsGuidance(
    craft.devices,
    brief.deviceIds && brief.deviceIds.length > 0 ? brief.deviceIds : (brief.deviceId ?? undefined),
    brief.customDevice,
  );
  const hasVerse = verseBlocks(story).length > 0;

  const plannedPages =
    config.pageTarget?.pages ?? Math.round((profile.density.minPages + profile.density.maxPages) / 2);
  const wordlessMax = wordlessAllowance(plannedPages, {
    exact,
    independent: config.readingModeId === "independent",
  });

  /** The caller's signal, cut off at the end of the generation's budget. */
  const deadlineAt = startedAt + GENERATION_BUDGET_MS;
  const inBudget = (): AbortSignal => signalUntil(signal, deadlineAt);
  /** How long the first plan took: what another full call is expected to need. */
  let fullCallMs = 0;
  /**
   * Another call may start: early enough, and one expected to take `expectMs`
   * (a full plan, unless said otherwise) still fits.
   */
  const mayStart = (latest: number, expectMs: number = fullCallMs): boolean => {
    const elapsed = Date.now() - startedAt;
    return elapsed < latest && elapsed + expectMs <= GENERATION_BUDGET_MS;
  };

  type PlanAsk = {
    edit?: string;
    previous?: ScreenplayDoc;
    fixedPages?: string[];
    /** A cut that keeps most pages: the book marked KEEP and WRITE, and the pages to write. */
    kept?: { plan: string; count: number; pages: string };
  };
  const promptFor = (args: PlanAsk) => {
    const isRevision = Boolean(args.edit && args.previous);
    return renderTextPrompt(resolvePromptsConfig(prompts), "screenplay", {
      vars: {
        spreadGuidance,
        textGuidance,
        ageGuidance: overlays.screenplay,
        densityGuidance: overlays.density,
        languageInstruction: language.promptInstruction,
        placementGuidance,
        configDescription: describeConfig(config, overlays),
        anchorsList: describeAnchors(included, config),
        story,
        previousJson: isRevision ? previousJsonOf(args.previous!, included) : "",
        edit: args.edit?.trim() ?? "",
        targetPages: config.pageTarget?.pages ?? "",
        wordsPerPage: config.pageTarget?.wordsPerPage ?? "",
        pageCase:
          config.pageTarget?.case === "thin"
            ? "thin stretch"
            : config.pageTarget?.case === "spread"
              ? "spread"
              : "natural length",
        deviceGuidance,
        safetyList: overlays.safetyList,
        safetyNote: overlays.safetyNote,
        wordlessMax,
        fixedCount: args.fixedPages?.length ?? 0,
        fixedPages: (args.fixedPages ?? []).map((text, i) => `Page ${i + 1}:\n${text}`).join("\n\n"),
        keptPlan: args.kept?.plan ?? "",
        writeCount: args.kept?.count ?? 0,
        writePages: args.kept?.pages ?? "",
        coverConcept,
      },
      flags: {
        isRevision,
        hasDensity: Boolean(overlays.density),
        hasPageTarget: Boolean(config.pageTarget),
        isSpread: config.pageTarget?.case === "spread",
        isThin: config.pageTarget?.case === "thin",
        hasVerse,
        hasDevice: Boolean(deviceGuidance),
        hasSafety: Boolean(overlays.safetyList),
        allowsWordless: wordlessMax > 0,
        hasFixedPages: Boolean(args.fixedPages?.length),
        hasKeptPages: Boolean(args.kept),
        hasPictured: included.some(looksFromPicture),
        hasCoverConcept: Boolean(coverConcept),
      },
    });
  };

  const callModel = async (args: PlanAsk & { temperature: number; signal?: AbortSignal }): Promise<RawScreenplay> => {
    const callSignal = args.signal ?? signal;
    const { system, user } = promptFor(args);
    return withRetry(
      () =>
        provider.generateStructured<RawScreenplay>(creds, {
          model,
          schema: screenplaySchema,
          schemaName: "screenplay",
          temperature: args.temperature,
          maxOutputTokens: 16_384,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          signal: callSignal,
        }),
      { signal: callSignal },
    );
  };

  /** Only the pages marked WRITE: a fraction of the answer a whole plan is, so a fraction of the wait. */
  const callPages = async (
    kept: NonNullable<PlanAsk["kept"]>,
    callSignal: AbortSignal | undefined,
  ): Promise<z.infer<typeof screenplayPagesSchema>> => {
    const { system, user } = promptFor({ kept });
    return withRetry(
      () =>
        provider.generateStructured<z.infer<typeof screenplayPagesSchema>>(creds, {
          model,
          schema: screenplayPagesSchema,
          schemaName: "screenplayPages",
          temperature: 0.2,
          maxOutputTokens: 16_384,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          signal: callSignal,
        }),
      { signal: callSignal },
    );
  };

  const reviewPlan = async (doc: ScreenplayDoc): Promise<{ page: number; problem: string; fix: string }[]> => {
    const { system, user } = renderTextPrompt(resolvePromptsConfig(prompts), "screenplayReview", {
      vars: {
        reader: describeReader(config, overlays),
        anchorsList: describeAnchors(included, config),
        story,
        planText: planTextOf(doc, included),
        maxIssues: REVIEW_MAX_ISSUES,
        safetyList: overlays.safetyList,
      },
      flags: { hasSafety: Boolean(overlays.safetyList) },
    });
    const reviewSignal = inBudget();
    const result = await withRetry(
      () =>
        provider.generateStructured<z.infer<typeof reviewSchema>>(creds, {
          model,
          schema: reviewSchema,
          schemaName: "screenplayReview",
          temperature: 0.1,
          maxOutputTokens: 2_048,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          signal: reviewSignal,
        }),
      { signal: reviewSignal },
    );
    // Only a real page, and no more than asked: the model's list is a request, not an order.
    return result.issues
      .filter((i) => i.page >= 1 && i.page <= doc.spreads.length && i.problem.trim())
      .slice(0, REVIEW_MAX_ISSUES)
      .map((i) => ({ page: i.page, problem: i.problem.trim(), fix: i.fix.trim() }));
  };

  /** The lines that belong together beyond what the text's own layout shows; none until read. */
  let ties: Tie[] = [];
  /** Setups and the reveals that answer them, read with the ties: a page turn belongs between each pair. */
  let turns: Turn[] = [];
  const locale = config.contentLocale;

  /** One model call that names the rhymes, refrains and repeats of the story, and its setups and reveals. It never fails the plan. */
  const readTies = async (): Promise<{ ties: Tie[]; turns: Turn[] }> => {
    const none = { ties: [] as Tie[], turns: [] as Turn[] };
    const atoms = atomsOf(story, locale);
    if (atoms.length < 2) return none;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const { system, user } = renderTextPrompt(resolvePromptsConfig(prompts), "screenplayTies", {
        vars: { story: numberedAtoms(atoms), maxSpan: TIE_SPAN_MAX, turnSpan: TURN_SPAN_MAX },
        flags: {},
      });
      const asked = withRetry(
        () =>
          provider.generateStructured<z.infer<typeof tiesSchema>>(creds, {
            model,
            schema: tiesSchema,
            schemaName: "screenplayTies",
            temperature: 0,
            maxOutputTokens: 4_096,
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
            signal,
          }),
        { signal, retries: 1 },
      );
      const late = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), TIES_MAX_MS);
      });
      const result = await Promise.race([asked, late]);
      if (!result) {
        // Left to finish on its own; its answer is of no use any more.
        asked.catch(() => undefined);
        console.warn("[screenplay] the ties took too long; the text's own layout is used");
        return none;
      }
      const turns = sanitizeTurns(result.turns, atoms);
      // A reported tie that holds a reveal to its setup gives way to the turn.
      return { ties: tiesAcrossTurns(sanitizeTies(result.ties, atoms), turns), turns };
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn(`[screenplay] ties skipped: ${err instanceof Error ? err.message : String(err)}`);
      return none;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const baseTemperature = exact ? 0.2 : 0.6;
  const earlier = edit ? previous : undefined;

  /** Map, put everyone the words name on their page, and read the result. */
  const read = (raw: RawScreenplay): { raw: RawScreenplay; doc: ScreenplayDoc; check: ScreenplayCheck } => {
    const mapped = mapScreenplay(raw, included, earlier, anchors);
    const doc = withCoverDesign(completeScreenplayCast(mapped.doc, included, heroNames), coverDesign);
    return { raw, doc, check: inspect(doc, mapped.names) };
  };
  const inspect = (doc: ScreenplayDoc, names: NameIssue[]): ScreenplayCheck =>
    inspectScreenplay({
      doc,
      anchors: included,
      story,
      exact,
      // A requested edit may change the words; the story is then not the measure.
      checkText: !edit && Boolean(story.trim()),
      profile,
      wordFactor: language.wordCountFactor,
      names,
      wordlessAllowed: Math.max(wordlessMax, wordlessAllowance(doc.spreads.length, { exact, independent: config.readingModeId === "independent" })),
      ties,
      turns,
      locale,
    });
  const hasTextProblem = (check: ScreenplayCheck) => check.problems.some((p) => p.code === "text-mismatch");
  const hasCutProblem = (check: ScreenplayCheck) =>
    check.problems.some((p) => p.code === "verse-split" || p.code === "reveal-facing");

  // A book in several languages holds every language on each page: the lead aims for fewer words per page.
  const wordsPerPage = wordsPerPageFor(
    config.pageTarget?.wordsPerPage || Math.round(profile.density.targetWordsPerPage * language.wordCountFactor) || 40,
    bookLanguagesOf(config).length,
  );
  // How much one page's text box holds, in every language the book has.
  const room = pageTextRoom(config, input.pageRoom);

  /**
   * How many texts the pages are cut into. A double-page spread is one text on
   * two printed pages, so a target of N printed pages is fewer than N texts.
   */
  const piecesFor = (doc: ScreenplayDoc): number | undefined => {
    const pages = config.pageTarget?.pages;
    if (!pages) return undefined;
    return Math.max(1, pages - doc.spreads.filter((s) => s.kind === "spread" && !s.placeholder).length);
  };

  // The plan and the ties are asked for together: the ties are only needed once
  // the plan is read, so they add no waiting.
  const wantsTies = Boolean(input.findTies) && exact && !edit && Boolean(story.trim());
  const [first, found] = await Promise.all([
    callModel({ edit, previous, temperature: baseTemperature }).finally(() => {
      fullCallMs = Date.now() - startedAt;
    }),
    wantsTies ? readTies() : Promise.resolve({ ties: [] as Tie[], turns: [] as Turn[] }),
  ]);
  ties = found.ties;
  turns = found.turns;
  let current = read(first);
  let recutDone = false;

  /**
   * A new cut, planned at the least cost: a page whose words are exactly a
   * page of the current plan keeps its picture, and the model writes only the
   * pages whose words moved. A cut that keeps nothing is planned whole.
   */
  const keptBy = (recut: string[]): (RawSpread | null)[] => keptPages(current.raw.spreads, recut);
  /** What a cut is expected to take: a share of a full plan, for the pages it writes. */
  const cutMs = (recut: string[], kept: (RawSpread | null)[]): number => {
    const writes = kept.filter((k) => !k).length;
    if (writes === 0) return 0;
    if (writes === recut.length) return fullCallMs;
    return fullCallMs * Math.max(0.35, writes / recut.length);
  };
  const planCut = async (recut: string[], kept: (RawSpread | null)[], callSignal?: AbortSignal): Promise<RawScreenplay> => {
    const write = recut.map((_, i) => i).filter((i) => !kept[i]);
    if (write.length === recut.length) {
      return withFixedTexts(await callModel({ fixedPages: recut, temperature: 0.2, signal: callSignal }), recut);
    }
    let written: RawSpread[] = [];
    if (write.length > 0) {
      const oneLine = (text: string) => text.replace(/\n+/g, " / ");
      const side = current.doc.sideStory ? `Side story (pictures only): ${current.doc.sideStory.look}. ${current.doc.sideStory.arc}\n\n` : "";
      const plan =
        side +
        recut
          .map((text, i) => {
            const own = kept[i];
            return own
              ? `Page ${i + 1} — KEEP (${own.kind})\nWords: ${oneLine(text)}\nPicture: ${own.illustration}\nView of the place: ${own.view}${own.sideStep ? `\nSide story here: ${own.sideStep}` : ""}`
              : `Page ${i + 1} — WRITE\nWords: ${oneLine(text)}`;
          })
          .join("\n\n");
      const pages = write.map((i) => `Page ${i + 1}:\n${recut[i]}`).join("\n\n");
      written = (await callPages({ plan, count: write.length, pages }, callSignal)).spreads;
      console.warn(`[screenplay] re-cut keeps ${recut.length - write.length} of ${recut.length} pages; writing ${write.length}`);
    }
    const spreads = recut.map((text, i) => {
      const own = kept[i] ?? written[write.indexOf(i)] ?? written[written.length - 1];
      return own ? { ...own, text, wordless: false } : blankSpread(text);
    });
    return { ...current.raw, spreads };
  };

  // The words are not the author's: re-cut the pages here, and have the model
  // write only the pictures for them. No amount of asking is as sure as this.
  if (hasTextProblem(current.check)) {
    const recut = splitStoryIntoPages(story, { wordsPerPage, pages: piecesFor(current.doc), ties, turns, locale });
    const kept = keptBy(recut);
    if (!mayStart(RECUT_MAY_START_MS, cutMs(recut, kept)) || recut.length === 0) {
      throw new Error("The page plan did not keep the story's words. Nothing was changed; please try again.");
    }
    console.warn(`[screenplay] pages did not carry the story; re-cut into ${recut.length} pages: ${current.check.problems[0]?.message}`);
    current = read(await planCut(recut, kept));
    recutDone = true;
    if (hasTextProblem(current.check)) {
      throw new Error("The page plan did not keep the story's words. Nothing was changed; please try again.");
    }
  } else if (current.check.instruction && mayStart(REPAIR_MAY_START_MS)) {
    // Anything else wrong is sent back once, as a request to fix those pages.
    try {
      const repaired = read(
        await callModel({ edit: current.check.instruction, previous: current.doc, temperature: 0.2, signal: inBudget() }),
      );
      // Keep the better of the two; a repair that loses the words never wins.
      if (repaired.check.score <= current.check.score) current = repaired;
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn(`[screenplay] repair skipped: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // A page turn still goes through lines that belong together although fewer
  // would do, or a page carries more words than its text box holds (in every
  // language the book has) while an even cut would not: the pages are cut
  // here, where it costs least, and the model only writes the pictures for
  // them. The pages are as many as the plan has, or as the book's page target asks.
  const crowded = (texts: readonly string[]) => crowdedPages(texts, room).length;
  const crowdOf = (doc: ScreenplayDoc) => crowded(doc.spreads.map((s) => (s.wordless ? "" : (s.text ?? ""))));
  const crowdedNow = crowdOf(current.doc);
  if (!recutDone && (hasCutProblem(current.check) || crowdedNow > 0)) {
    const texts = current.doc.spreads.filter((s) => !s.wordless && (s.text ?? "").trim()).length;
    const pieces = piecesFor(current.doc) ?? (texts || undefined);
    const even = splitStoryIntoPages(story, { wordsPerPage, pages: pieces, ties, turns, locale });
    // The even cut balances words; when pages still crowd, the cut that balances
    // the lines each page takes in its box (every language counted) holds more.
    // It keeps paragraphs whole where they fit a page, and sentences always.
    const byLines = room && pieces && crowded(even) > 0 ? fitCut(story, pieces, room) : null;
    const recut = byLines && crowded(byLines) < crowded(even) && !hasCutProblem(current.check) ? byLines : even;
    const kept = keptBy(recut);
    // Crowding alone is only worth a call when the even cut holds more of the pages.
    const worth = hasCutProblem(current.check) || crowded(recut) < crowdedNow;
    if (worth && recut.length > 0 && mayStart(RECUT_MAY_START_MS, cutMs(recut, kept))) {
      try {
        const cutPlan = read(await planCut(recut, kept, inBudget()));
        // A re-cut that costs the plan anything else is not taken, unless it
        // makes words fit that would otherwise run out of their box.
        const fitsMore = crowdOf(cutPlan.doc) < crowdedNow;
        if (!hasTextProblem(cutPlan.check) && (fitsMore || cutPlan.check.score <= current.check.score)) current = cutPlan;
        else
          console.warn(
            `[screenplay] the re-cut for page turns or crowded pages made the plan worse (${cutPlan.check.problems.map((p) => p.code).join(", ")}); kept the first plan`,
          );
      } catch (err) {
        if (signal?.aborted) throw err;
        console.warn(`[screenplay] re-cut for page turns skipped: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  // A second reading, for what only a reader notices: a picture that is wrong
  // for the age, someone the story does not have, a picture against its words.
  if (input.review && !edit && Date.now() - startedAt < REVIEW_MAY_START_MS) {
    try {
      const found = await reviewPlan(current.doc);
      if (found.length > 0 && mayStart(REVIEW_FIX_MAY_START_MS)) {
        const instruction = `Fix only these pictures, and change nothing else: every page's words stay exactly as they are, and so does every other page.\n${found
          .map((issue) => `- Page ${issue.page}: ${issue.problem} ${issue.fix}`)
          .join("\n")}`;
        const fixed = read(await callModel({ edit: instruction, previous: current.doc, temperature: 0.2, signal: inBudget() }));
        // A fix that costs the plan anything else is not taken.
        if (fixed.check.score <= current.check.score) current = fixed;
        else console.warn("[screenplay] the review's fix made the plan worse; kept the first plan");
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn(`[screenplay] review skipped: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (current.check.problems.length > 0) {
    console.warn(
      `[screenplay] ${current.check.problems.length} problem(s) left: ${current.check.problems.map((p) => `${p.code}@${p.page ?? "-"}`).join(", ")}`,
    );
  }

  // Printable without adding a page: a spread that would start on a right-hand
  // page becomes a single page. fixPagination is the last guard, and does
  // nothing once that has run.
  return fixPagination(fitSpreadsToPages(current.doc).doc);
}

/** A page with its words and nothing else, for when the model returned too few. */
function blankSpread(text: string): RawSpread {
  return { kind: "single", text, illustration: "", layoutNote: "", continuity: "", wardrobe: [], wordless: false, anchors: [], offstage: [], hints: [], shot: "medium", angle: "eye", view: "main", adds: "", sideStep: "" };
}

/**
 * For each page of a new cut, the planned page whose words are exactly the
 * same (spaces aside), each planned page used once and in order; null where
 * the words moved. Exported for scripts/screenplay-invariants.ts.
 */
export function keptPages<S extends { text: string; wordless: boolean }>(planned: S[], recut: string[]): (S | null)[] {
  const norm = (text: string) => text.replace(/\s+/g, " ").trim();
  const pool = planned.filter((s) => !s.wordless && s.text.trim());
  let from = 0;
  return recut.map((text) => {
    const at = pool.findIndex((s, j) => j >= from && norm(s.text) === norm(text));
    if (at < 0) return null;
    from = at + 1;
    return pool[at];
  });
}

/** The model's plan with each page's text replaced by the one cut in code. */
function withFixedTexts(raw: RawScreenplay, pages: string[]): RawScreenplay {
  const last = raw.spreads[raw.spreads.length - 1];
  const spreads = pages.map((text, i) => {
    const own = raw.spreads[i] ?? last;
    return own
      ? { ...own, text, wordless: false }
      : blankSpread(text);
  });
  return { ...raw, spreads };
}

/**
 * Resolve a list of LLM-provided anchor names to ids, tolerantly. Returns the
 * matched ids (deduped) and any names that could not be resolved so the caller
 * can warn instead of silently dropping them. Duplicate anchor names are
 * surfaced as ambiguous (first match used).
 *
 * A name that is not exactly an anchor's name or alias still resolves when it
 * holds exactly ONE anchor's name as whole words ("Mia (the girl)"), or sits
 * wholly inside exactly one anchor's name. Anything that could be two people
 * ("Mia's teddy" next to Mia and Teddy) stays unresolved rather than guessed:
 * a guess attaches the wrong person's reference sheet to the page.
 */
export function matchAnchorNames(
  names: string[],
  anchors: Anchor[],
): { ids: string[]; unmatched: string[]; ambiguous: string[] } {
  const byNorm = new Map<string, string[]>();
  const canonicalKeys: { key: string; ids: string[] }[] = [];
  const push = (key: string, id: string, canonical: boolean) => {
    const ids = byNorm.get(key) ?? [];
    if (!ids.includes(id)) ids.push(id);
    byNorm.set(key, ids);
    if (canonical) canonicalKeys.push({ key, ids });
  };
  for (const a of anchors) {
    const key = normalizeAnchorName(a.name);
    if (key) push(key, a.id, true);
    for (const aliasKey of anchorNameKeys(a)) {
      if (aliasKey !== key) push(aliasKey, a.id, false);
    }
  }

  const ids: string[] = [];
  const unmatched: string[] = [];
  const ambiguous: string[] = [];
  const seen = new Set<string>();

  const unique = (list: { ids: string[] }[]): string[] | undefined => {
    const all = [...new Set(list.flatMap((entry) => entry.ids))];
    return all.length === 1 ? all : undefined;
  };

  for (const raw of names) {
    const norm = normalizeAnchorName(raw);
    if (!norm) continue;
    let hit = byNorm.get(norm);
    // Canonical names only, so an alias like "blue toy elephant" does not
    // swallow a lone color word.
    if (!hit) {
      const words = ` ${norm} `;
      hit =
        unique(canonicalKeys.filter(({ key }) => words.includes(` ${key} `))) ??
        unique(canonicalKeys.filter(({ key }) => ` ${key} `.includes(words)));
    }
    if (!hit || hit.length === 0) {
      unmatched.push(raw);
      continue;
    }
    if (hit.length > 1) ambiguous.push(raw);
    const id = hit[0];
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }

  return { ids, unmatched, ambiguous };
}

/**
 * Who the picture holds, and who the words name that it does not. Someone the
 * plan both lists and keeps off the picture is off it: that is the plan saying
 * so on purpose, and a character drawn where the words say they are not spoils
 * the page. A hint keeps them on the picture, in part, and puts them there when
 * the plan forgot to list them.
 */
function pictureVisibility(
  cast: { anchorIds: string[]; anchorNames: string[] },
  offstageNames: string[],
  rawHints: { anchor: string; hint: string }[],
  anchors: Anchor[],
  nameById: Map<string, string>,
): { anchorIds: string[]; anchorNames: string[]; offstageIds?: string[]; hints?: { anchorId: string; hint: string }[] } {
  const hints = rawHints.flatMap((entry) => {
    const hint = withoutStyleAsides(entry.hint.trim());
    const { ids } = matchAnchorNames([entry.anchor], anchors);
    return hint && ids[0] ? [{ anchorId: ids[0], hint }] : [];
  });
  const hinted = new Set(hints.map((h) => h.anchorId));
  const offstage = matchAnchorNames(offstageNames, anchors).ids.filter((id) => !hinted.has(id));
  const ids = [...cast.anchorIds.filter((id) => !offstage.includes(id)), ...[...hinted].filter((id) => !cast.anchorIds.includes(id))];
  return {
    anchorIds: ids,
    anchorNames: ids.map((id) => nameById.get(id) ?? ""),
    ...(offstage.length > 0 ? { offstageIds: offstage } : {}),
    ...(hints.length > 0 ? { hints } : {}),
  };
}

/** Map LLM output (anchor names) into the stored doc (anchor ids). */
/** The cover design a plan's covers carry, when they carry one. */
export function coverDesignOf(doc?: ScreenplayDoc | null): CoverDesign | null {
  const front = doc?.frontCover;
  return front?.conceptId && front.letteringId ? { conceptId: front.conceptId, letteringId: front.letteringId } : null;
}

/** Both covers carry the book's design, so every render of either reads it. */
function withCoverDesign(doc: ScreenplayDoc, design: CoverDesign | null): ScreenplayDoc {
  if (!design) return doc;
  const stamp = <T extends ScreenplayDoc["frontCover"]>(cover: T): T =>
    cover ? { ...cover, conceptId: design.conceptId, letteringId: design.letteringId } : cover;
  return { ...doc, frontCover: stamp(doc.frontCover), backCover: stamp(doc.backCover) };
}

function mapScreenplay(
  raw: RawScreenplay,
  anchors: Anchor[],
  previous?: ScreenplayDoc,
  /** Every anchor the book has, left-out ones too: something the author left out is not missing. */
  every: Anchor[] = anchors,
): { doc: ScreenplayDoc; names: NameIssue[] } {
  const names: NameIssue[] = [];
  const nameById = new Map(anchors.map((a) => [a.id, a.name]));
  // Resolve LLM-provided names to ids AND record the canonical anchor name in
  // the same slot, so the reference can self-heal by name if ids ever drift.
  const toRefs = (
    listed: string[],
    page: NameIssue["page"],
  ): { anchorIds: string[]; anchorNames: string[] } => {
    const { ids, unmatched, ambiguous } = matchAnchorNames(listed, anchors);
    unmatched.forEach((name) => names.push({ page, name, kind: "unknown" }));
    ambiguous.forEach((name) => names.push({ page, name, kind: "ambiguous" }));
    return { anchorIds: ids, anchorNames: ids.map((id) => nameById.get(id) ?? "") };
  };

  // The side story is a look and a course, both needed; without a look it cannot come back the same.
  const sideLook = withoutStyleAsides((raw.sideStory?.look ?? "").trim());
  const sideStory: SideStory | undefined = sideLook
    ? { look: sideLook, arc: withoutStyleAsides((raw.sideStory?.arc ?? "").trim()) }
    : undefined;
  const spreads: ScreenplaySpread[] = raw.spreads.map((s, i) => {
    // A model writes a line break as a real one or as the two characters \n.
    const text = restoreModelLineBreaks(s.text);
    const wardrobe = (s.wardrobe ?? []).flatMap((entry) => {
      const outfit = withoutStyleAsides(entry.outfit.trim());
      const { ids } = matchAnchorNames([entry.anchor], anchors);
      return outfit && ids[0] ? [{ anchorId: ids[0], outfit }] : [];
    });
    const continuity = withoutStyleAsides((s.continuity ?? "").trim());
    const cast = toRefs(s.anchors, i + 1);
    const visibility = pictureVisibility(cast, s.offstage ?? [], s.hints ?? [], anchors, nameById);
    const adds = withoutStyleAsides((s.adds ?? "").trim());
    const sideStep = sideStory ? withoutStyleAsides((s.sideStep ?? "").trim()) : "";
    return {
      id: uid(),
      kind: s.kind,
      text,
      // The book's look is set once for the whole book; a page's brief only says what is drawn.
      illustration: withoutStyleAsides(s.illustration),
      layoutNote: s.layoutNote,
      ...(continuity ? { continuity } : {}),
      ...(wardrobe.length > 0 ? { wardrobe } : {}),
      // Wordless is only ever on purpose: a page that has words is not.
      ...(s.wordless && !text.trim() ? { wordless: true } : {}),
      ...cast,
      ...visibility,
      ...(s.shot && s.angle ? { shot: { size: s.shot, angle: s.angle } } : {}),
      ...(s.view ? { view: s.view } : {}),
      ...(adds ? { adds } : {}),
      ...(sideStep ? { sideStep } : {}),
    };
  });
  // Only what the book really has no anchor for: a name that resolves to one is listed.
  const unlisted = [
    ...new Set(
      (raw.unlisted ?? [])
        .map((name) => name.trim().slice(0, 80))
        .filter((name) => name && matchAnchorNames([name], every).ids.length === 0),
    ),
  ].slice(0, UNLISTED_MAX);
  const doc: ScreenplayDoc = {
    notes: raw.notes,
    spreads,
    ...(unlisted.length > 0 ? { unlisted } : {}),
    ...(sideStory ? { sideStory } : {}),
    frontCover: {
      title: raw.frontCover.title,
      subtitle: raw.frontCover.subtitle,
      illustration: withoutStyleAsides(raw.frontCover.illustration),
      ...toRefs(raw.frontCover.anchors, "front"),
    },
    // The back cover carries no words of its own: only words the reader added survive a revision.
    backCover: {
      title: previous?.backCover?.title ?? "",
      subtitle: previous?.backCover?.subtitle ?? "",
      illustration: withoutStyleAsides(raw.backCover.illustration),
      ...toRefs(raw.backCover.anchors, "back"),
    },
    spine: { text: raw.spineText },
  };

  if (names.length > 0) {
    console.warn(
      `[screenplay] ${names.length} anchor name(s) from the model did not resolve to exactly one anchor: ${names.map((n) => `${n.name} (${n.kind})`).join(", ")}`,
    );
  }
  return { doc, names };
}
