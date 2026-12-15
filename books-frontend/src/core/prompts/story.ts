/**
 * Compiles a story brief plus the age band's Story-craft rules into the
 * variables and flags the `storyDraft/*` and `storyCheck/*` templates expect.
 *
 * Kept separate from the pipeline so the backend can resolve the exact same
 * rules when validating an incoming request, and so the admin preview and the
 * real call can never drift apart.
 */
import { metreById, metreLines } from "../story/metres";
import { editCraftBlock } from "../story/editCrafts";
import { lengthChoiceOf, storyTargetWords, withStoryTarget } from "../story/storyLength";
import type { StoryBrief, BookConfig, StoryPremise } from "../types";
import type { PremiseAngle } from "../story/premiseAngles";
import type { AgeBandStoryCraft } from "../config/storyCraftCatalog";
import { ageBandLabel } from "../config/storyCraftCatalog";
import { optionGuidance, optionsGuidance, resolveStoryCraft, type StoryCraftConfig } from "../config/storyCraft";
import { getBookLanguage } from "../config/bookLanguages";
import { castHasDetails, castPromptLines, heroesLine, namedCast, namedHeroes } from "../story/brief";
import { mentionedNames } from "../pipeline/storyValidate";
import type { ReadingModeId } from "../config/readingModes";
import { rareWordsOverBudget, type CommonWords } from "../story/wordLevel";
import { sourceTextForPrompt } from "../story/sourceText";
import { examplePassagesBlock, type ExamplePassage } from "../story/examplePassages";
import { detailPromptLines, houseRulesBlock, type StoryDetailId } from "../guide/storyDetails";
import { stockPhrasesFor, wornTitleShapesFor } from "../story/wordCraft";
import { languagePack } from "../languages";
import {
  resolveAudienceProfile,
  resolveAvoidList,
  type AudienceSource,
} from "../config/audience";
import type { AudienceProfile } from "../config/audienceCatalog";
import { evaluationRubric, resolveAudienceOverlays } from "./audience";
import { resolveAgeLlmGuidance } from "./age";
import type { PromptContext } from "./context";
import { resolvePromptsConfig } from "./context";
import { renderTextPrompt } from "./render";
import type { StoryRevisionSelection } from "../story/revision";

function craftFromCtx(
  ctx?: Pick<PromptContext, "storyCraft"> | StoryCraftConfig | null,
): StoryCraftConfig | null | undefined {
  if (!ctx) return null;
  return "storyCraft" in ctx ? ctx.storyCraft : (ctx as StoryCraftConfig);
}

/**
 * The rules in force for an age band.
 *
 * Story craft supplies the curated LISTS an author picks from; the audience
 * profile supplies every RULE — length, beats, sentence ceiling, hero age and
 * the avoid list — because those have to agree with the page pacing and the
 * rubric, which live there too. Rules an admin set under the old story-craft
 * editor are folded into the profile as a base layer, so this is a change of
 * owner rather than a loss of configuration.
 */
export function resolveStoryCraftFor(
  ageRangeId: string,
  ctx?: Pick<PromptContext, "storyCraft" | "audience" | "ageWriting"> | StoryCraftConfig | null,
): AgeBandStoryCraft {
  const lists = resolveStoryCraft(ageRangeId, craftFromCtx(ctx));
  const profile = resolveAudienceProfile(ageRangeId, audienceSourceFrom(ctx));
  return {
    ...lists,
    structure: {
      minWords: profile.structure.minWords,
      maxWords: profile.structure.maxWords,
      targetWords: profile.structure.targetWords,
      beats: profile.structure.beats,
      maxSentenceWords: profile.structure.maxSentenceWords,
    },
    protagonist: profile.protagonist,
    safety: { avoid: resolveAvoidList(profile), note: profile.safety.note },
  };
}

/**
 * A story-craft-shaped argument is not an audience source, and passing one as
 * if it were would silently resolve the shipped bands instead of the admin's.
 */
function audienceSourceFrom(
  ctx?: Pick<PromptContext, "storyCraft" | "audience" | "ageWriting"> | StoryCraftConfig | null,
): AudienceSource | null {
  if (!ctx) return null;
  if ("version" in ctx && "bands" in ctx) return { storyCraft: ctx as StoryCraftConfig };
  return ctx as AudienceSource;
}

function protagonistSentence(craft: AgeBandStoryCraft): string {
  return craft.protagonist.guidance
    .replace(/\{\{\s*min\s*\}\}/g, String(craft.protagonist.minAge))
    .replace(/\{\{\s*max\s*\}\}/g, String(craft.protagonist.maxAge));
}

/** The parent's house rules for a book, fenced for a prompt; "" when there are none. */
export function houseRulesFor(brief: StoryBrief | null | undefined): string {
  return houseRulesBlock(brief?.details?.rules?.text ?? "");
}

export { wantsVerse } from "../story/verseBrief";
import { wantsVerse } from "../story/verseBrief";

export interface StoryPromptParts {
  system: string;
  user: string;
  craft: AgeBandStoryCraft;
  /** The band's full editorial profile — density targets, rubric, plot flag. */
  profile: AudienceProfile;
}

/**
 * Build the draft prompt for a brief. `repairInstruction` turns on the retry
 * block, which explains what the rejected attempt got wrong.
 */
/** Story details each draft template renders with a block of its own; the rest go in `{{briefDetails}}`. */
const TEMPLATE_DETAILS: Record<string, readonly StoryDetailId[]> = {
  "storyDraft/guided": ["about", "place", "telling"],
  "storyDraft/coWrite": ["about", "place", "telling", "moment", "time", "include"],
};

export function buildStoryDraftPrompt(
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale">,
  brief: StoryBrief,
  ctx?: PromptContext | null,
  repairInstruction?: string,
  /** Per-draft picks the builder cannot make itself (it stays deterministic). */
  extras?: {
    examples?: readonly ExamplePassage[];
    /** The editor's critique asked for the draft once more: the first draft and the notes. */
    revision?: { previousDraft: string; editorNotes: string };
  },
): StoryPromptParts {
  const baseCraft = resolveStoryCraftFor(config.ageRangeId, ctx);
  const profile = resolveAudienceProfile(config.ageRangeId, ctx);
  const language = getBookLanguage(config.contentLocale);
  const craft: AgeBandStoryCraft = {
    ...baseCraft,
    // The book's own length: the range in this language, and one target moved
    // by the reading mode and the parent's "shorter" / "longer".
    structure: withStoryTarget(
      {
        ...baseCraft.structure,
        minWords: Math.max(1, Math.round(baseCraft.structure.minWords * language.wordCountFactor)),
        maxWords: Math.max(1, Math.round(baseCraft.structure.maxWords * language.wordCountFactor)),
        targetWords: baseCraft.structure.targetWords
          ? Math.max(1, Math.round(baseCraft.structure.targetWords * language.wordCountFactor))
          : undefined,
      },
      {
        // A mode the age group does not offer (kept from an age before) moves nothing, as in its guidance.
        readingModeId:
          config.readingModeId && profile.readingModes.includes(config.readingModeId as ReadingModeId) ? config.readingModeId : null,
        length: lengthChoiceOf(brief.details),
      },
    ),
  };
  const effectiveDeviceIds =
    brief.deviceIds && brief.deviceIds.length > 0 ? brief.deviceIds : brief.deviceId ?? undefined;
  const themeGuidance = optionGuidance(craft.themes, brief.themeId ?? undefined, brief.customTheme);
  const deviceGuidance = optionsGuidance(craft.devices, effectiveDeviceIds, brief.customDevice);
  const settingGuidance = optionGuidance(
    craft.settings,
    brief.settingId ?? undefined,
    brief.customSetting,
  );

  const key = brief.mode === "co-write" ? "storyDraft/coWrite" : "storyDraft/guided";
  const briefDetails = detailPromptLines(brief, craft, TEMPLATE_DETAILS[key] ?? []);
  const sourceText = sourceTextForPrompt(brief);
  const stockPhrases = stockPhrasesFor(config.contentLocale).join("; ");
  const examples = examplePassagesBlock(extras?.examples ?? []);
  // The parent's own plot is the idea: a card picked before it was typed is not.
  const premise = premiseLines(brief.customTheme?.trim() ? undefined : brief.premise);
  const chosenMetre = wantsVerse(brief) ? metreById(brief.verseMetre) : null;
  const metre = chosenMetre ? metreLines(chosenMetre, config.contentLocale) : "";
  const { system, user } = renderTextPrompt(resolvePromptsConfig(ctx), key, {
    vars: {
      age: ageBandLabel(config.ageRangeId),
      ageGuidance: resolveAgeLlmGuidance(config.ageRangeId, config.readingModeId, ctx),
      languageInstruction: language.promptInstruction,
      heroLine: heroesLine(brief),
      cast: castPromptLines(brief),
      occasion: brief.occasion?.trim() ?? "",
      when: brief.when?.trim() ?? "",
      where: brief.where?.trim() ?? "",
      mustInclude: brief.mustInclude?.trim() ?? "",
      sourceText,
      themeGuidance,
      deviceGuidance,
      settingGuidance,
      protagonistGuidance: protagonistSentence(craft),
      minWords: String(craft.structure.minWords),
      maxWords: String(craft.structure.maxWords),
      targetWords: String(storyTargetWords(craft.structure)),
      beats: String(craft.structure.beats),
      maxSentenceWords: String(craft.structure.maxSentenceWords),
      // Semicolons, not commas: individual entries contain commas of their own,
      // and a comma-joined list reads as one long sentence to the model.
      safetyList: craft.safety.avoid.join("; "),
      safetyNote: craft.safety.note,
      repairInstruction: repairInstruction ?? "",
      briefDetails,
      stockPhrases,
      examples,
      premise,
      previousDraft: extras?.revision?.previousDraft ?? "",
      editorNotes: extras?.revision?.editorNotes ?? "",
      metre,
    },
    flags: {
      hasTheme: Boolean(themeGuidance),
      hasDevice: Boolean(deviceGuidance),
      hasRoles: castHasDetails(brief),
      hasDetails: Boolean(briefDetails),
      hasSetting: Boolean(settingGuidance),
      hasSentenceLimit: craft.structure.maxSentenceWords > 0,
      hasWhen: Boolean(brief.when?.trim()),
      hasWhere: Boolean(brief.where?.trim()),
      hasMustInclude: Boolean(brief.mustInclude?.trim()),
      hasSourceText: Boolean(sourceText),
      isRepair: Boolean(repairInstruction),
      plotRequired: profile.structure.plotRequired,
      hasStockPhrases: Boolean(stockPhrases),
      hasVerse: wantsVerse(brief),
      hasExamples: Boolean(examples),
      hasPremise: Boolean(premise),
      isRevision: Boolean(extras?.revision),
      hasMetre: Boolean(metre),
    },
  });

  return { system, user, craft, profile };
}

/**
 * Build the advisory age-fit prompt for a story the author wrote themselves.
 *
 * `dimensionIds` is returned alongside the prompt because the caller has to
 * validate the model's structured answer against exactly the rows it was asked
 * about — a fit for a dimension nobody asked for is noise.
 */
export function buildStoryFitPrompt(
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale">,
  story: string,
  actualWords: number,
  ctx?: PromptContext | null,
): StoryPromptParts & { dimensionIds: string[] } {
  const baseCraft = resolveStoryCraftFor(config.ageRangeId, ctx);
  const profile = resolveAudienceProfile(config.ageRangeId, ctx);
  const language = getBookLanguage(config.contentLocale);
  const craft: AgeBandStoryCraft = {
    ...baseCraft,
    structure: {
      ...baseCraft.structure,
      minWords: Math.max(1, Math.round(baseCraft.structure.minWords * language.wordCountFactor)),
      maxWords: Math.max(1, Math.round(baseCraft.structure.maxWords * language.wordCountFactor)),
    },
  };
  const overlays = resolveAudienceOverlays(config.ageRangeId, config.readingModeId, ctx);
  const rubric = evaluationRubric(profile);
  const { system, user } = renderTextPrompt(resolvePromptsConfig(ctx), "storyCheck/ageFit", {
    vars: {
      age: profile.label,
      // The evaluation channel, not the writing one: the check wants to know
      // what this age USUALLY reads like, not the instructions a drafting model
      // would have been given.
      ageGuidance: overlays.evaluation || overlays.story,
      dimensionRubric: rubric.instruction,
      dimensionIds: rubric.ids.join(", "),
      languageName: language.englishName,
      story,
      actualWords: String(actualWords),
      minWords: String(craft.structure.minWords),
      maxWords: String(craft.structure.maxWords),
      safetyList: craft.safety.avoid.join("; "),
    },
    flags: { hasRubric: rubric.ids.length > 0 },
  });
  return { system, user, craft, profile, dimensionIds: rubric.ids };
}

/** Build the translation and cultural adaptation prompt for an existing story. */
export function buildStoryTranslatePrompt(
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale" | "storyBrief">,
  story: string,
  title: string | undefined,
  sourceLocale?: string | null,
  ctx?: PromptContext | null,
  subtitle?: string,
  /** The book's people, places and things, one per line, when it has any. */
  knownNames?: string,
  /** Why a previous attempt was rejected, for the one repair pass. */
  repairInstruction?: string,
): StoryPromptParts {
  const baseCraft = resolveStoryCraftFor(config.ageRangeId, ctx);
  const targetLanguage = getBookLanguage(config.contentLocale);
  const sourceLanguage = getBookLanguage(sourceLocale);
  const brief = config.storyBrief;
  const effectiveDeviceIds = brief?.deviceIds && brief.deviceIds.length > 0
    ? brief.deviceIds
    : brief?.deviceId ?? undefined;
  const deviceGuidance = brief
    ? optionsGuidance(baseCraft.devices, effectiveDeviceIds, brief.customDevice)
    : "";
  // The same limits a draft in this language is written to. A story the reader wrote is theirs, so
  // its length is never pushed into a range; the sentence cap and the never-include list still hold.
  const minWords = Math.max(1, Math.round(baseCraft.structure.minWords * targetLanguage.wordCountFactor));
  const maxWords = Math.max(1, Math.round(baseCraft.structure.maxWords * targetLanguage.wordCountFactor));

  const { system, user } = renderTextPrompt(resolvePromptsConfig(ctx), "storyDraft/translate", {
    vars: {
      age: ageBandLabel(config.ageRangeId),
      ageGuidance: resolveAgeLlmGuidance(config.ageRangeId, config.readingModeId, ctx),
      languageInstruction: targetLanguage.promptInstruction,
      sourceLanguage: sourceLanguage.englishName,
      targetLanguage: targetLanguage.englishName,
      currentTitle: title?.trim() ?? "",
      currentSubtitle: subtitle?.trim() ?? "",
      currentStory: story.trim(),
      deviceGuidance,
      knownNames: knownNames?.trim() ?? "",
      minWords: String(minWords),
      maxWords: String(maxWords),
      maxSentenceWords: String(baseCraft.structure.maxSentenceWords),
      safetyList: baseCraft.safety.avoid.join("; "),
      safetyNote: baseCraft.safety.note,
      repairInstruction: repairInstruction ?? "",
      houseRules: houseRulesFor(brief),
    },
    flags: {
      hasRules: Boolean(houseRulesFor(brief)),
      hasLength: Boolean(brief) && brief?.mode !== "own",
      hasSentenceLimit: baseCraft.structure.maxSentenceWords > 0,
      hasTitle: Boolean(title?.trim()),
      hasSubtitle: Boolean(subtitle?.trim()),
      hasDevice: Boolean(deviceGuidance),
      hasKnownNames: Boolean(knownNames?.trim()),
      isRepair: Boolean(repairInstruction),
    },
  });

  return {
    system,
    user,
    craft: { ...baseCraft, structure: { ...baseCraft.structure, minWords, maxWords } },
    profile: resolveAudienceProfile(config.ageRangeId, ctx),
  };
}

/** Build a surgical edit prompt whose output names every exact text replacement. */
export function buildStoryRevisionPrompt(
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale" | "storyBrief">,
  story: string,
  instruction: string,
  selection?: StoryRevisionSelection,
  ctx?: PromptContext | null,
): StoryPromptParts {
  const craft = resolveStoryCraftFor(config.ageRangeId, ctx);
  const language = getBookLanguage(config.contentLocale);
  const brief = config.storyBrief;
  const effectiveDeviceIds = brief?.deviceIds && brief.deviceIds.length > 0
    ? brief.deviceIds
    : brief?.deviceId ?? undefined;
  const deviceGuidance = brief
    ? optionsGuidance(craft.devices, effectiveDeviceIds, brief.customDevice)
    : "";

  const skillCraft = editCraftBlock(instruction, config.contentLocale);
  const { system, user } = renderTextPrompt(resolvePromptsConfig(ctx), "storyEdit/revise", {
    vars: {
      age: ageBandLabel(config.ageRangeId),
      ageGuidance: resolveAgeLlmGuidance(config.ageRangeId, config.readingModeId, ctx),
      languageInstruction: language.promptInstruction,
      deviceGuidance,
      instruction: instruction.trim(),
      selectedPassage: selection?.text ?? "",
      currentStory: story,
      houseRules: houseRulesFor(brief),
      skillCraft,
    },
    flags: {
      hasDevice: Boolean(deviceGuidance),
      hasSelection: Boolean(selection),
      hasRules: Boolean(houseRulesFor(brief)),
      hasSkillCraft: Boolean(skillCraft),
    },
  });

  return { system, user, craft, profile: resolveAudienceProfile(config.ageRangeId, ctx) };
}

/** One complete revised manuscript. Used when the change is the whole story's voice or shape. */
export function buildStoryRewritePrompt(
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale" | "storyBrief">,
  story: string,
  instruction: string,
  ctx?: PromptContext | null,
): { system: string; user: string } {
  const language = getBookLanguage(config.contentLocale);
  const craft = resolveStoryCraftFor(config.ageRangeId, ctx);
  const brief = config.storyBrief;
  const effectiveDeviceIds = brief?.deviceIds && brief.deviceIds.length > 0 ? brief.deviceIds : brief?.deviceId ?? undefined;
  const deviceGuidance = brief ? optionsGuidance(craft.devices, effectiveDeviceIds, brief.customDevice) : "";
  const houseRules = houseRulesFor(brief);
  const skillCraft = editCraftBlock(instruction, config.contentLocale);
  return renderTextPrompt(resolvePromptsConfig(ctx), "storyEdit/rewrite", {
    vars: {
      age: ageBandLabel(config.ageRangeId),
      ageGuidance: resolveAgeLlmGuidance(config.ageRangeId, config.readingModeId, ctx),
      languageInstruction: language.promptInstruction,
      deviceGuidance,
      houseRules,
      instruction: instruction.trim(),
      currentStory: story,
      skillCraft,
    },
    flags: { hasDevice: Boolean(deviceGuidance), hasRules: Boolean(houseRules), hasSkillCraft: Boolean(skillCraft) },
  });
}

/**
 * The review of a freshly written draft: the age band's evaluation overlay and
 * rubric, its never-include list, and everything the parent asked for, exactly
 * as the writer was told it (the draft prompt's user part).
 */
export function buildStoryReviewPrompt(
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale">,
  brief: StoryBrief,
  story: string,
  ctx?: PromptContext | null,
): { system: string; user: string } {
  const draft = buildStoryDraftPrompt(config, brief, ctx);
  const overlays = resolveAudienceOverlays(config.ageRangeId, config.readingModeId, ctx);
  const rubric = evaluationRubric(draft.profile);
  const houseRules = houseRulesFor(brief);
  return renderTextPrompt(resolvePromptsConfig(ctx), "storyReview/draft", {
    vars: {
      age: draft.profile.label,
      ageGuidance: overlays.evaluation || overlays.story,
      dimensionRubric: rubric.instruction,
      languageName: getBookLanguage(config.contentLocale).englishName,
      safetyList: draft.craft.safety.avoid.join("; "),
      maxSentenceWords: String(draft.craft.structure.maxSentenceWords || "no fixed"),
      houseRules,
      briefDetails: draft.user,
      story,
    },
    flags: { hasRubric: rubric.ids.length > 0, hasRules: Boolean(houseRules), hasDetails: true },
  });
}

/** Most notes one critique gives: the few that matter most. */
export const CRITIQUE_MAX_NOTES = 4;

/**
 * The editor's critique of a freshly written draft: the age band's evaluation
 * overlay and rubric, and everything the writer was asked for, premise included.
 */
export function buildStoryCritiquePrompt(
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale">,
  brief: StoryBrief,
  story: string,
  ctx?: PromptContext | null,
  options: { patchOnly?: boolean } = {},
): { system: string; user: string } {
  const draft = buildStoryDraftPrompt(config, brief, ctx);
  const overlays = resolveAudienceOverlays(config.ageRangeId, config.readingModeId, ctx);
  const rubric = evaluationRubric(draft.profile);
  const houseRules = houseRulesFor(brief);
  return renderTextPrompt(resolvePromptsConfig(ctx), "storyCritique/draft", {
    vars: {
      age: draft.profile.label,
      ageGuidance: overlays.evaluation || overlays.story,
      dimensionRubric: rubric.instruction,
      languageName: getBookLanguage(config.contentLocale).englishName,
      safetyList: draft.craft.safety.avoid.join("; "),
      minWords: String(draft.craft.structure.minWords),
      maxWords: String(draft.craft.structure.maxWords),
      maxNotes: String(CRITIQUE_MAX_NOTES),
      houseRules,
      briefDetails: draft.user,
      story,
    },
    flags: { hasRubric: rubric.ids.length > 0, hasRules: Boolean(houseRules), patchOnly: Boolean(options.patchOnly) },
  });
}

/** The verse editor's prompt: the whole poem, its metre, and the pairs code flagged. */
export function buildStoryVersePrompt(
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale">,
  brief: StoryBrief,
  story: string,
  flagged: string,
  ctx?: PromptContext | null,
): { system: string; user: string } {
  const draft = buildStoryDraftPrompt(config, brief, ctx);
  const overlays = resolveAudienceOverlays(config.ageRangeId, config.readingModeId, ctx);
  const houseRules = houseRulesFor(brief);
  const chosen = metreById(brief.verseMetre);
  const metre = chosen ? metreLines(chosen, config.contentLocale) : "";
  return renderTextPrompt(resolvePromptsConfig(ctx), "storyVerse/fix", {
    vars: {
      age: draft.profile.label,
      ageGuidance: overlays.story,
      languageName: getBookLanguage(config.contentLocale).englishName,
      metre,
      rhymeRules: languagePack(config.contentLocale).verse.rules,
      safetyList: draft.craft.safety.avoid.join("; "),
      houseRules,
      story,
      flagged,
    },
    flags: { hasMetre: Boolean(metre), hasRules: Boolean(houseRules) },
  });
}

/**
 * The targeted repair of a fresh draft that missed a hard rule (a name, the
 * parent's rules, the length, sentence length): the exact problems code
 * found, and the whole draft to fix in place.
 */
export function buildStoryFixPrompt(
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale">,
  brief: StoryBrief,
  story: string,
  problems: string,
  ctx?: PromptContext | null,
): { system: string; user: string } {
  const draft = buildStoryDraftPrompt(config, brief, ctx);
  const overlays = resolveAudienceOverlays(config.ageRangeId, config.readingModeId, ctx);
  const houseRules = houseRulesFor(brief);
  const verse = wantsVerse(brief);
  const chosen = verse ? metreById(brief.verseMetre) : undefined;
  const metre = chosen ? metreLines(chosen, config.contentLocale) : "";
  return renderTextPrompt(resolvePromptsConfig(ctx), "storyFix/draft", {
    vars: {
      age: draft.profile.label,
      ageGuidance: overlays.story,
      languageName: getBookLanguage(config.contentLocale).englishName,
      metre,
      safetyList: draft.craft.safety.avoid.join("; "),
      minWords: String(draft.craft.structure.minWords),
      maxWords: String(draft.craft.structure.maxWords),
      maxSentenceWords: String(draft.craft.structure.maxSentenceWords || "no fixed"),
      houseRules,
      briefDetails: draft.user,
      problems,
      story,
    },
    flags: { hasMetre: Boolean(metre), hasVerse: verse, hasRules: Boolean(houseRules) },
  });
}

/** The writer's thinking line, to translate into the reader's language. */
export function buildStoryThoughtPrompt(line: string, language: string, ctx?: PromptContext | null): { system: string; user: string } {
  return renderTextPrompt(resolvePromptsConfig(ctx), "storyThought/translate", { vars: { language, line }, flags: {} });
}

/** Most lines one line edit may change: a line edit, not a rewrite. */
export const LINE_EDIT_MAX_CHANGES = 8;

/**
 * The line edit of a freshly written draft: the age band's story overlay, the
 * craft rules, the parent's rules and everything they asked for (with the
 * storyteller's voice), exactly as the writer was told it.
 */
export function buildStoryLineEditPrompt(
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale">,
  brief: StoryBrief,
  story: string,
  ctx?: PromptContext | null,
  extra?: { commonWords?: CommonWords | null },
): { system: string; user: string } {
  const draft = buildStoryDraftPrompt(config, brief, ctx);
  const overlays = resolveAudienceOverlays(config.ageRangeId, config.readingModeId, ctx);
  const houseRules = houseRulesFor(brief);
  const stockPhrases = stockPhrasesFor(config.contentLocale).join("; ");
  const hardWords = extra?.commonWords
    ? rareWordsOverBudget(story, {
        common: extra.commonWords,
        locale: config.contentLocale,
        ageRangeId: config.ageRangeId,
        // Names the parent gave for people outside the cast too ("their dog Brummbart").
        names: [...namedHeroes(brief), ...namedCast(brief).map((c) => c.name), ...mentionedNames(brief)],
      }).words
    : [];
  return renderTextPrompt(resolvePromptsConfig(ctx), "storyLineEdit/draft", {
    vars: {
      age: draft.profile.label,
      ageGuidance: overlays.story,
      languageName: getBookLanguage(config.contentLocale).englishName,
      stockPhrases: stockPhrases || "none listed",
      maxSentenceWords: String(draft.craft.structure.maxSentenceWords || "the age group's"),
      maxChanges: String(LINE_EDIT_MAX_CHANGES),
      houseRules,
      hardWords: hardWords.join(", "),
      briefDetails: draft.user,
      story,
    },
    flags: { hasRules: Boolean(houseRules), hasDetails: true, hasVerse: wantsVerse(brief), hasHardWords: hardWords.length > 0 },
  });
}

/** A premise as the writer reads it, one labelled line per part; "" when there is none. */
export function premiseLines(premise: StoryPremise | null | undefined): string {
  if (!premise) return "";
  return [
    `Title idea: ${premise.title}`,
    `The idea: ${premise.hook}`,
    `Wants: ${premise.want}`,
    `In the way: ${premise.obstacle}`,
    `The turn: ${premise.turn}`,
    `Last page: ${premise.ending}`,
    ...(premise.refrain?.trim() ? [`A line that may return: ${premise.refrain.trim()}`] : []),
  ].join("\n");
}

/**
 * Pitch premises for a book: one per angle dealt by code, from everything known
 * about the book as the writer would be told it (names, theme, details, the
 * parent's own words), inside the age band's story overlay and safety list.
 */
export function buildStoryPremisePrompt(
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale">,
  brief: StoryBrief,
  angles: readonly PremiseAngle[],
  ctx?: PromptContext | null,
  /** Titles this family has already been pitched, newest first. */
  recentTitles: readonly string[] = [],
): { system: string; user: string } {
  const draft = buildStoryDraftPrompt(config, { ...brief, premise: undefined }, ctx);
  const overlays = resolveAudienceOverlays(config.ageRangeId, config.readingModeId, ctx);
  const houseRules = houseRulesFor(brief);
  return renderTextPrompt(resolvePromptsConfig(ctx), "storyPremise/ideas", {
    vars: {
      age: draft.profile.label,
      ageGuidance: overlays.story,
      languageName: getBookLanguage(config.contentLocale).englishName,
      count: String(angles.length),
      angles: angles.map((a, i) => `${i + 1}. [${a.id}] ${a.brief}`).join("\n"),
      stockPhrases: stockPhrasesFor(config.contentLocale).join("; ") || "none listed",
      safetyList: draft.craft.safety.avoid.join("; "),
      houseRules,
      briefDetails: draft.user,
      recentTitles: recentTitles.map((title) => `- ${title}`).join("\n"),
      wornTitles: wornTitleShapesFor(config.contentLocale).join("; "),
    },
    flags: { hasRules: Boolean(houseRules), hasRecent: recentTitles.length > 0 },
  });
}
