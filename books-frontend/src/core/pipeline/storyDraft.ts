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
import type { BookConfig, StoryBrief, StoryPremise } from "../types";
import { withRetry } from "./retry";
import type { PromptContext } from "../prompts/context";
import { buildStoryDraftPrompt, wantsVerse } from "../prompts/story";
import { pickVoice } from "../story/voiceCards";
import { generateStoryPremises, pickPremise, PREMISES_FOR_PICK, wantsPitchedPremise, type PitchedPremise } from "./storyPremises";
import { pickExamplePassages, type ExamplePassage } from "../story/examplePassages";
import { inspectDraft, issueScore, type DraftIssues } from "./storyValidate";
import { wordCount } from "../story/brief";
import { restoreModelLineBreaks } from "../story/lineBreaks";
import { readPartialFields } from "../story/partialJson";
import type { ProviderId } from "../config/options";
import { reviewStoryDraft, type StoryReviewResult } from "./storyReview";
import { applyLineEdits, proposeLineEdits, type LineEditResult } from "./storyLineEdit";

const storyDraftSchema = z.object({
  title: z.string(),
  story: z.string(),
  subtitles: z.array(z.string()).optional(),
});

export type StoryDraft = z.infer<typeof storyDraftSchema>;

/** At most three distinct, short subtitle ideas, none repeating the title. */
export function cleanSubtitleIdeas(ideas: readonly string[] | undefined, title: string): string[] {
  const key = (text: string) => text.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const seen = new Set([key(title)]);
  const out: string[] = [];
  for (const raw of ideas ?? []) {
    const idea = raw.trim().replace(/^["'“”„«»]+|["'“”„«»]+$/g, "").trim();
    if (!idea || idea.length > 80 || seen.has(key(idea))) continue;
    seen.add(key(idea));
    out.push(idea);
    if (out.length === 3) break;
  }
  return out;
}

/** The model one pipeline step runs on. `run` wraps its calls, so the caller can apply that model's parameters and attribute its spend. */
export interface StoryStepModel {
  provider: ProviderId;
  model: string;
  creds: ProviderCredentials;
  run?: <T>(fn: () => Promise<T>) => Promise<T>;
}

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
   * Review the finished draft against the age band and the parent's wishes
   * before it is returned (`pipeline/storyReview.ts`), on its own model. `run`
   * wraps the review's calls, so the caller can apply that model's parameters
   * and attribute its spend. Absent: no review (the step is switched off).
   */
  review?: StoryStepModel;
  /** What the review found and changed, for logs and the evaluation. */
  onReview?: (result: StoryReviewResult) => void;
  /**
   * Line-edit the draft's weakest lines (`pipeline/storyLineEdit.ts`) on its
   * own model, at the same time as the review. Absent: no line edit.
   */
  lineEdit?: StoryStepModel;
  /** What the line edit proposed, kept and dropped, for logs and the evaluation. */
  onLineEdit?: (result: LineEditResult) => void;
  /**
   * Pitch premises and build the draft on one (`pipeline/storyPremises.ts`),
   * on its own model, when the parent neither picked an idea card nor told us
   * the plot. Absent: the writer invents the idea itself.
   */
  premise?: StoryStepModel;
  /** The premises pitched and the one written, for logs and the evaluation. */
  onPremise?: (chosen: StoryPremise | null, pitched: readonly PitchedPremise[]) => void;
  /** The storyteller's voice the draft is written in (chosen by the parent or picked), for logs and the evaluation. */
  onVoice?: (voiceId: string | null) => void;
  /** Random source for the picked voice and examples; tests pass a fixed one. */
  random?: () => number;
  /** Show the writer example passages for its age and voice (on unless false). */
  examples?: boolean;
  /** The example passages the writer was shown, for the evaluation's echo check. */
  onExamples?: (passages: readonly ExamplePassage[]) => void;
}

/**
 * The brief with a storyteller's voice in it. The parent's choice (or own
 * words) stands; otherwise one of the band's voices is picked at random, so
 * the same idea written twice does not come out in the same voice.
 */
export function withStoryteller(
  brief: StoryBrief,
  config: BookConfig,
  prompts?: PromptContext,
  random?: () => number,
): { brief: StoryBrief; voiceId: string | null } {
  const chosen = brief.details?.storyteller;
  if (chosen?.ids?.length || chosen?.text?.trim()) return { brief, voiceId: chosen.ids?.[0] ?? null };
  const { craft } = buildStoryDraftPrompt(config, brief, prompts);
  const voice = pickVoice(craft.voices, { bedtime: brief.details?.bedtime?.on === true, verse: wantsVerse(brief), random });
  if (!voice) return { brief, voiceId: null };
  return { brief: { ...brief, details: { ...(brief.details ?? {}), storyteller: { ids: [voice.id] } } }, voiceId: voice.id };
}

export type StoryDraftProgress =
  | { phase: "idea"; premise: StoryPremise }
  | { phase: "writing"; title: string; story: string }
  | { phase: "polishing"; reason: PolishReason };

/** Why a first draft is written once more, in words a reader can be shown. */
export type PolishReason = "names" | "rules" | "longer" | "shorter" | "sentences" | "review" | "lineEdit";

/** The reason the reader is told, the one that matters most first: a missing name, the parent's rules, the length, then sentences. */
export function polishReason(issues: DraftIssues, story: string, maxWords: number): PolishReason {
  if (issues.missingNames.length > 0 || issues.missingMentioned.length > 0) return "names";
  if (issues.ruleMisses.length > 0) return "rules";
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
  const withIdea = await withPremise(input);
  if (withIdea.premise) input.onProgress?.({ phase: "idea", premise: withIdea.premise });
  const voiced = withStoryteller(withIdea, input.config, input.prompts, input.random);
  input.onVoice?.(voiced.voiceId);
  const run = { ...input, brief: voiced.brief };
  const examples =
    input.examples === false
      ? []
      : pickExamplePassages({
          locale: input.config.contentLocale,
          ageRangeId: input.config.ageRangeId,
          voiceId: voiced.voiceId,
          verse: wantsVerse(voiced.brief),
          random: input.random,
        });
  input.onExamples?.(examples);
  const drafted = await writeStoryDraft(run, examples);
  return input.review || input.lineEdit ? polished(run, drafted) : drafted;
}

/**
 * The brief with a premise to build on: the parent's pick stands; otherwise,
 * when the step runs and the parent did not tell us the plot, a few are
 * pitched and one is picked. A pitch that fails or returns nothing leaves the
 * brief as it was, and the writer invents the idea itself as before.
 */
async function withPremise(input: GenerateStoryDraftInput): Promise<StoryBrief> {
  const { brief, config, signal, prompts, random } = input;
  if (!input.premise || !wantsPitchedPremise(brief)) return brief;
  const step = input.premise;
  try {
    const call = () =>
      generateStoryPremises({
        brief,
        config,
        count: PREMISES_FOR_PICK,
        provider: step.provider,
        model: step.model,
        creds: step.creds,
        signal,
        prompts,
        random,
      });
    const pitched = await (step.run ? step.run(call) : call());
    const chosen = pickPremise(pitched, random);
    input.onPremise?.(chosen, pitched);
    return chosen ? { ...brief, premise: chosen } : brief;
  } catch (err) {
    if (signal?.aborted) throw err;
    console.warn(`Story premise skipped: ${err instanceof Error ? err.message : String(err)}`);
    return brief;
  }
}

/**
 * The review and the line edit, run at the same time on the finished draft so
 * the parent waits for the slower of the two, not both. Neither can cost the
 * parent their story: a step that fails or returns nothing leaves the draft as
 * written. Review fixes land first and only if the draft's own checks (names,
 * the parent's word rules, the length) are no worse; the line edits then land
 * one by one on the result, each only if it breaks nothing.
 */
async function polished(input: GenerateStoryDraftInput, draft: StoryDraft): Promise<StoryDraft> {
  const { brief, config, signal, prompts, onProgress, onReview, onLineEdit } = input;
  onProgress?.({ phase: "polishing", reason: input.lineEdit ? "lineEdit" : "review" });
  const step = async <T,>(name: string, model: StoryStepModel | undefined, call: (m: StoryStepModel) => Promise<T>): Promise<T | null> => {
    if (!model) return null;
    try {
      return await (model.run ? model.run(() => call(model)) : call(model));
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn(`Story ${name} skipped: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  };
  const base = { story: draft.story, brief, config, signal, prompts };
  const [review, proposals] = await Promise.all([
    step("review", input.review, (m) => reviewStoryDraft({ ...base, provider: m.provider, model: m.model, creds: m.creds })),
    step("line edit", input.lineEdit, (m) => proposeLineEdits({ ...base, provider: m.provider, model: m.model, creds: m.creds })),
  ]);

  const { craft } = buildStoryDraftPrompt(config, brief, prompts);
  let story = draft.story;
  if (review) {
    onReview?.(review);
    if (review.applied > 0) {
      const before = issueScore(inspectDraft(story, brief, craft.structure, config.contentLocale));
      const after = issueScore(inspectDraft(review.story, brief, craft.structure, config.contentLocale));
      if (after <= before) story = review.story;
    }
  }
  if (proposals) {
    const edited = applyLineEdits(story, proposals, { brief, structure: craft.structure, locale: config.contentLocale });
    onLineEdit?.(edited);
    story = edited.story;
  }
  return story === draft.story ? draft : { ...draft, story };
}

async function writeStoryDraft(input: GenerateStoryDraftInput, examples: readonly ExamplePassage[] = []): Promise<StoryDraft> {
  const { brief, config, creds, model, signal, prompts, onProgress } = input;
  const provider = getTextProvider(config.textModel!.provider);

  const write = async (repairInstruction?: string, follow?: (raw: string) => void): Promise<StoryDraft> => {
    const { system, user } = buildStoryDraftPrompt(config, brief, prompts, repairInstruction, { examples });
    const result = await withRetry(
      () =>
        provider.generateStructured<StoryDraft>(creds, {
          model,
          schema: storyDraftSchema,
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
    return {
      title,
      story: restoreModelLineBreaks(result.story).trim(),
      subtitles: cleanSubtitleIdeas(result.subtitles, title),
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
