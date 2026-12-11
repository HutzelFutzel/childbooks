/**
 * Story draft: turns a {@link StoryBrief} into a complete first story the
 * author can edit. Two shapes of input share this one pipeline —
 *   - `guided`   — one name plus a theme, the fastest path to a real book;
 *   - `co-write` — the real cast, occasion, when and where.
 * The `own` mode never comes here; it goes to `storyFit` for an advisory read.
 *
 * Age-appropriateness is enforced from two sides: the age band's Story-craft
 * rules go into the prompt, and the returned draft is checked against them,
 * with one repair retry when it misses.
 */
import { z } from "zod";
import { getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
import type { Anchor, BookConfig, StoryBrief } from "../types";
import { withRetry } from "./retry";
import type { PromptContext } from "../prompts/context";
import { buildStoryDraftPrompt } from "../prompts/story";
import { inspectDraft, issueScore, type DraftIssues } from "./storyValidate";
import { wordCount } from "../story/brief";
import { restoreModelLineBreaks } from "../story/lineBreaks";
import { readPartialFields } from "../story/partialJson";
import { cleanSubtitleIdeas } from "../story/subtitleIdeas";
import { analysisSchema, storyFactsInstruction, type AnalysisResult } from "./analysis";

const storyDraftSchema = z.object({
  title: z.string(),
  story: z.string(),
  subtitles: z.array(z.string()).optional(),
});

/**
 * The draft with the reading of it in the same answer. The facts come after
 * the words, so the story still streams from its first word.
 */
const storyDraftWithFactsSchema = storyDraftSchema.extend({
  summary: analysisSchema.shape.summary,
  anchors: analysisSchema.shape.anchors,
  embeddings: analysisSchema.shape.embeddings,
});

export type StoryDraft = z.infer<typeof storyDraftSchema> & {
  /** The reading of this draft, as the model returned it, when it was asked for. */
  facts?: AnalysisResult;
};

export { cleanSubtitleIdeas };

export interface GenerateStoryDraftInput {
  brief: StoryBrief;
  config: BookConfig;
  creds: ProviderCredentials;
  model: string;
  signal?: AbortSignal;
  prompts?: PromptContext;
  /**
   * Follow the writing. Called with the title and story as far as they are
   * written (`writing`), each time either grows; a provider attempt that is
   * retried starts again from nothing, so the text can also get shorter.
   * `polishing` says the first draft missed the age group's rules, and why; the
   * second pass is then followed from its first word like the first was. Its
   * result replaces the first only when it is better.
   */
  onProgress?: (progress: StoryDraftProgress) => void;
  /**
   * Also read the story as it is written: who is in it, the places and things
   * that recur. The book then needs no separate reading of a story it just got.
   * `previousAnchors` are the subjects the book already has, so a rewrite keeps them.
   */
  readFacts?: { previousAnchors?: Anchor[] };
}

export type StoryDraftProgress =
  | { phase: "writing"; title: string; story: string }
  | { phase: "polishing"; reason: PolishReason };

/** Why a first draft is written once more, in words a reader can be shown. */
export type PolishReason = "names" | "longer" | "shorter" | "sentences";

/** The reason the reader is told, the one that matters most first: a missing name, then the length, then sentences. */
export function polishReason(issues: DraftIssues, story: string, maxWords: number): PolishReason {
  if (issues.missingNames.length > 0 || issues.missingMentioned.length > 0) return "names";
  if (issues.wordMiss > 0) return wordCount(story) > maxWords ? "shorter" : "longer";
  return "sentences";
}

/** The title and story inside a structured answer that is still being written. */
export function partialStoryDraft(raw: string): { title: string; story: string } {
  const fields = readPartialFields(raw, ["title", "story"]);
  // A model that double-escapes its line breaks writes `\\n`; while only the
  // backslash has arrived, hold it back rather than show it.
  const story = restoreModelLineBreaks(fields.story?.value ?? "").replace(/\\$/, "");
  return { title: fields.title?.value.trim() ?? "", story: story.replace(/^\s+/, "") };
}

/** Write a complete story (+ title) from the brief. */
export async function generateStoryDraft(input: GenerateStoryDraftInput): Promise<StoryDraft> {
  const { brief, config, creds, model, signal, prompts, onProgress, readFacts } = input;
  const provider = getTextProvider(config.textModel!.provider);
  const factsRules = readFacts ? storyFactsInstruction(config, prompts, readFacts.previousAnchors) : "";

  const write = async (repairInstruction?: string, follow?: (raw: string) => void): Promise<StoryDraft> => {
    const prompt = buildStoryDraftPrompt(config, brief, prompts, repairInstruction);
    const system = factsRules ? `${prompt.system}\n\n${factsRules}` : prompt.system;
    const user = prompt.user;
    const result = await withRetry(
      () =>
        provider.generateStructured<z.infer<typeof storyDraftSchema> & Partial<AnalysisResult>>(creds, {
          model,
          schema: (factsRules ? storyDraftWithFactsSchema : storyDraftSchema) as typeof storyDraftSchema,
          schemaName: "story_draft",
          temperature: 0.8,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          signal,
          ...(follow ? { onText: follow } : {}),
        }),
      { signal },
    );
    const title = result.title.trim();
    const facts: AnalysisResult | undefined =
      factsRules && typeof result.summary === "string" && Array.isArray(result.anchors)
        ? { summary: result.summary, anchors: result.anchors, embeddings: result.embeddings ?? [] }
        : undefined;
    return {
      title,
      story: restoreModelLineBreaks(result.story).trim(),
      subtitles: cleanSubtitleIdeas(result.subtitles, title),
      ...(facts ? { facts } : {}),
    };
  };

  const { craft } = buildStoryDraftPrompt(config, brief, prompts);
  let last = "";
  const follow = onProgress
    ? (raw: string) => {
        const partial = partialStoryDraft(raw);
        const key = `${partial.title}\u0000${partial.story}`;
        if (key === last) return;
        last = key;
        onProgress({ phase: "writing", ...partial });
      }
    : undefined;
  const first = await write(undefined, follow);
  const firstIssues = inspectDraft(first.story, brief, craft.structure, config.contentLocale);
  if (!firstIssues.repairInstruction) return first;

  // One repair pass, then keep whichever attempt is closer to the rules — a
  // second miss is still a perfectly readable story, and a third call would
  // cost more than the difference is worth.
  onProgress?.({ phase: "polishing", reason: polishReason(firstIssues, first.story, craft.structure.maxWords) });
  last = "";
  const second = await write(firstIssues.repairInstruction, follow);
  const secondIssues = inspectDraft(second.story, brief, craft.structure, config.contentLocale);
  return issueScore(secondIssues) <= issueScore(firstIssues) ? second : first;
}
