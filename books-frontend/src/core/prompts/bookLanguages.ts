/**
 * The variables and flags of the `bookTranslate/*`, `bookStyle/*` and
 * `bookBackTranslate/*` templates (`pipeline/lineTranslate.ts`), kept apart
 * from the pipeline so the admin preview and the real call never drift.
 */
import { getBookLanguage, type BookLanguageId } from "../config/bookLanguages";
import { languagePack } from "../languages";
import type { BookConfig } from "../types";
import { resolveAgeLlmGuidance } from "./age";
import type { PromptContext } from "./context";
import { resolvePromptsConfig } from "./context";
import { renderTextPrompt } from "./render";
import { houseRulesFor, resolveStoryCraftFor } from "./story";

type Prompt = { system: string; user: string };

export interface LinesPromptInput {
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "storyBrief">;
  lead: BookLanguageId;
  target: BookLanguageId;
  styleCard: string;
  /** Rhyme in the target language (the lead rhymes and the parent did not choose to stay close). */
  rhymes: boolean;
  /** The lead rhymes, but the parent chose to stay close in this language. */
  stayClose: boolean;
  names: string;
  context: string;
  kept: string;
  lines: string;
  repairInstruction?: string;
}

export function buildLinesTranslatePrompt(input: LinesPromptInput, ctx?: PromptContext | null): Prompt {
  const craft = resolveStoryCraftFor(input.config.ageRangeId, ctx);
  const houseRules = houseRulesFor(input.config.storyBrief);
  return renderTextPrompt(resolvePromptsConfig(ctx), "bookTranslate/lines", {
    vars: {
      leadLanguage: getBookLanguage(input.lead).englishName,
      targetLanguage: getBookLanguage(input.target).englishName,
      styleCard: input.styleCard,
      rhymeRules: languagePack(input.target).verse.rules,
      names: input.names,
      ageGuidance: resolveAgeLlmGuidance(input.config.ageRangeId, input.config.readingModeId, ctx),
      maxSentenceWords: String(craft.structure.maxSentenceWords),
      safetyList: craft.safety.avoid.join("; "),
      houseRules,
      context: input.context,
      kept: input.kept,
      lines: input.lines,
      repairInstruction: input.repairInstruction ?? "",
    },
    flags: {
      rhymes: input.rhymes,
      stayClose: input.stayClose,
      hasNames: Boolean(input.names.trim()),
      hasSentenceLimit: craft.structure.maxSentenceWords > 0,
      hasRules: Boolean(houseRules),
      hasContext: Boolean(input.context.trim()),
      hasKept: Boolean(input.kept.trim()),
      isRepair: Boolean(input.repairInstruction),
    },
  });
}

export function buildNamesTranslatePrompt(
  input: { lead: BookLanguageId; target: BookLanguageId; entries: string; story: string },
  ctx?: PromptContext | null,
): Prompt {
  return renderTextPrompt(resolvePromptsConfig(ctx), "bookTranslate/names", {
    vars: {
      leadLanguage: getBookLanguage(input.lead).englishName,
      targetLanguage: getBookLanguage(input.target).englishName,
      entries: input.entries,
      story: input.story,
    },
    flags: {},
  });
}

export function buildStyleReadPrompt(input: { lang: BookLanguageId; story: string }, ctx?: PromptContext | null): Prompt {
  return renderTextPrompt(resolvePromptsConfig(ctx), "bookStyle/read", {
    vars: { language: getBookLanguage(input.lang).englishName, story: input.story },
    flags: {},
  });
}

export function buildBackTranslatePrompt(
  input: { source: BookLanguageId; readerLanguage: string; lines: string },
  ctx?: PromptContext | null,
): Prompt {
  return renderTextPrompt(resolvePromptsConfig(ctx), "bookBackTranslate/lines", {
    vars: { sourceLanguage: getBookLanguage(input.source).englishName, readerLanguage: input.readerLanguage, lines: input.lines },
    flags: {},
  });
}

export function buildScopeAskPrompt(input: { lang: BookLanguageId; before: string; after: string }, ctx?: PromptContext | null): Prompt {
  return renderTextPrompt(resolvePromptsConfig(ctx), "bookScope/ask", {
    vars: { language: getBookLanguage(input.lang).englishName, before: input.before, after: input.after },
    flags: {},
  });
}

export function buildLanguageRevisePrompt(
  input: { config: Pick<BookConfig, "ageRangeId">; lang: BookLanguageId; instruction: string; lines: string },
  ctx?: PromptContext | null,
): Prompt {
  const craft = resolveStoryCraftFor(input.config.ageRangeId, ctx);
  return renderTextPrompt(resolvePromptsConfig(ctx), "bookRevise/lines", {
    vars: {
      language: getBookLanguage(input.lang).englishName,
      instruction: input.instruction,
      lines: input.lines,
      safetyList: craft.safety.avoid.join("; "),
    },
    flags: {},
  });
}
