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
import type { Anchor, BookConfig, StoryBrief, StoryPremise } from "../types";
import { withRetry } from "./retry";
import type { PromptContext } from "../prompts/context";
import { buildStoryDraftPrompt, wantsVerse } from "../prompts/story";
import { pickVoice } from "../story/voiceCards";
import type { StoryIdeaMemory } from "../story/ideaMemory";
import type { CommonWords } from "../story/wordLevel";
import { generateStoryPremises, pickPremise, PREMISES_FOR_PICK, wantsPitchedPremise, type PitchedPremise } from "./storyPremises";
import { pickExamplePassages, type ExamplePassage } from "../story/examplePassages";
import { inspectDraft, issueScore, type DraftIssues } from "./storyValidate";
import { wordCount } from "../story/brief";
import { restoreModelLineBreaks } from "../story/lineBreaks";
import { readPartialFields } from "../story/partialJson";
import { cleanSubtitleIdeas } from "../story/subtitleIdeas";
import { analyzeStory, type StoryReading } from "./analysis";
import type { ProviderId } from "../config/options";
import { REVIEW_MAX_CHANGED_SHARE, reviewStoryDraft, type StoryReviewResult } from "./storyReview";
import { applyLineEdits, proposeLineEdits, type LineEditResult } from "./storyLineEdit";
import { applyVerseFixes, proposeVerseFixes, type VerseFixResult } from "./storyVerse";
import { checkVerse, verseFaultScore, type Pronouncer } from "../story/verse";
import { isMetreId, pickMetre } from "../story/metres";
import { applyCritiqueChanges, applyExactFixes, critiqueAsksRevision, critiqueStoryDraft, editorNotesText, type StoryCritique } from "./storyCritique";
import { verseTargets } from "./storyVerse";
import { fixStoryDraft, needsRewrite } from "./storyFix";
import { thoughtHeadline } from "./storyPace";

const storyDraftSchema = z.object({
  title: z.string(),
  story: z.string(),
  subtitles: z.array(z.string()).optional(),
});

export type StoryDraft = z.infer<typeof storyDraftSchema> & {
  /**
   * The reading of this draft: who is in it, the places and things that recur.
   * Read while the draft is polished, so it costs the reader no time; absent
   * when it was not asked for, failed, or the draft was written again after it.
   */
  facts?: StoryReading & { model: string };
};

export { cleanSubtitleIdeas };

/** The model one pipeline step runs on. `run` wraps its calls, so the caller can apply that model's parameters and attribute its spend. */
export interface StoryStepModel {
  provider: ProviderId;
  model: string;
  creds: ProviderCredentials;
  run?: <T>(fn: () => Promise<T>) => Promise<T>;
}

export interface GenerateStoryDraftInput {
  brief: StoryBrief;
  /** What this family was pitched lately, so a premise the pipeline picks is new to them. */
  ideaMemory?: StoryIdeaMemory | null;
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
   * Also read the finished draft: who is in it, the places and things that
   * recur, on the reading's own model (`step`). It runs alongside the polish,
   * so the book needs no separate reading of a story it just got and the
   * reader waits no longer. `previousAnchors` are the subjects the book
   * already has, so a rewrite keeps them.
   */
  readFacts?: { previousAnchors?: Anchor[]; step: StoryStepModel };
  /**
   * When everything after the first draft must be done (ms since the epoch):
   * the repair, the editor's revision and the polish. A step still running then
   * is skipped and the best draft so far is returned, so a request with a time
   * limit of its own never fails a story the reader has already watched being
   * written. Only `signal` (the reader's Stop, or the hard limit) fails the draft.
   */
  finishBy?: number;
  /** Set by the pipeline for the steps after the first draft: the run's own signal, which alone fails the draft. */
  runSignal?: AbortSignal;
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
  lineEdit?: StoryStepModel & { commonWords?: CommonWords | null };
  /** What the line edit proposed, kept and dropped, for logs and the evaluation. */
  onLineEdit?: (result: LineEditResult) => void;
  /**
   * Repair a draft that missed a hard rule in place (`pipeline/storyFix.ts`),
   * on its own model, before any thought of writing it whole again. Absent:
   * a miss is repaired by the writer, as a whole new draft.
   */
  fix?: StoryStepModel;
  /**
   * Pitch premises and build the draft on one (`pipeline/storyPremises.ts`),
   * on its own model, when the parent neither picked an idea card nor told us
   * the plot. Absent: the writer invents the idea itself.
   */
  premise?: StoryStepModel;
  /**
   * The editor's critique of the finished draft (`pipeline/storyCritique.ts`),
   * on its own model, before the review and the line edit. When it asks for a
   * revision, the writer writes the draft once more with the notes, wrapped in
   * `runRevision` (the caller books it as the critique's work, not the
   * parent's). Absent: no critique.
   */
  critique?: StoryStepModel & { runRevision?: <T>(fn: () => Promise<T>) => Promise<T> };
  /** What the critique said, and whether its revision was kept, for logs and the evaluation. */
  onCritique?: (critique: StoryCritique, outcome: CritiqueOutcome) => void;
  /**
   * For a rhyming draft: code checks the rhymes and beats, and the verse
   * editor (`pipeline/storyVerse.ts`) rewrites only the pairs that fail, on its
   * own model, at the same time as the other polish steps. `pronounce` decides
   * English rhymes (the CMU dictionary, loaded by the caller). Absent: no
   * verse edit.
   */
  verse?: StoryStepModel & { pronounce?: Pronouncer | null };
  /** What the verse check found, and what the verse editor kept, for logs and the evaluation. */
  onVerse?: (result: VerseFixResult & { flagged: number }) => void;
  /** The metre a rhyming draft is written in, for logs and the evaluation. */
  onMetre?: (metreId: string | null) => void;
  /**
   * Each step starting and ending (the idea, the writing, a repair, the editor,
   * the review, the line edit, the verse check, a revision), for the reader's
   * progress and the run's timeline. Also sent through `onProgress` as `step`.
   */
  onStep?: (event: StoryStepEvent) => void;
  /** What the polish changed, once it is done. Also sent through `onProgress` as `summary`. */
  onSummary?: (summary: PolishSummary) => void;
  /**
   * Wraps the writer's own calls (the first draft and a repair), so the caller
   * can book them under their own step in the cost breakdown.
   */
  writerRun?: <T>(step: "write" | "repair", fn: () => Promise<T>) => Promise<T>;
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
  | { phase: "polishing"; reason: PolishReason }
  | ({ phase: "step" } & StoryStepEvent)
  | { phase: "summary"; summary: PolishSummary }
  /** What the writer is working on while it thinks, in one short line (only from models that summarize their thinking). */
  | { phase: "thinking"; headline: string };

export { STORY_STEP_IDS, emptyPolishSummary, type PolishSummary, type StoryStepEvent, type StoryStepId } from "./storySteps";
import { emptyPolishSummary, type PolishSummary, type StoryStepEvent, type StoryStepId } from "./storySteps";

function emitStep(input: Pick<GenerateStoryDraftInput, "onStep" | "onProgress">, event: StoryStepEvent): void {
  input.onStep?.(event);
  input.onProgress?.({ phase: "step", ...event });
}

/** Run one step, telling the caller when it starts and ends. Errors pass through, marked as a failed end. */
async function timed<T>(input: Pick<GenerateStoryDraftInput, "onStep" | "onProgress">, step: StoryStepId, fn: () => Promise<T>): Promise<T> {
  emitStep(input, { step, state: "start" });
  try {
    const value = await fn();
    emitStep(input, { step, state: "end", ok: true });
    return value;
  } catch (err) {
    emitStep(input, { step, state: "end", ok: false });
    throw err;
  }
}

/**
 * The signal for the steps after the first draft: the run's own, and the time
 * left until `finishBy`. When only the time ran out, the step is skipped, not failed.
 */
function afterDraftSignal(input: Pick<GenerateStoryDraftInput, "signal" | "finishBy">): AbortSignal | undefined {
  if (input.finishBy === undefined) return input.signal;
  const left = AbortSignal.timeout(Math.max(0, input.finishBy - Date.now()));
  return input.signal ? AbortSignal.any([input.signal, left]) : left;
}

/** The input for a step after the first draft: its signal runs out at `finishBy`; the run's own is kept. */
function afterDraftInput(input: GenerateStoryDraftInput): GenerateStoryDraftInput {
  if (input.runSignal || input.finishBy === undefined) return input;
  // A run with no signal of its own is never stopped: only its steps' time can run out.
  return { ...input, signal: afterDraftSignal(input), runSignal: input.signal ?? new AbortController().signal };
}

/** Whether the reader stopped the run (or its hard limit passed), not just a step's time. */
function runStopped(input: Pick<GenerateStoryDraftInput, "signal" | "runSignal">): boolean {
  return Boolean((input.runSignal ?? input.signal)?.aborted);
}

/** Why a first draft is written once more, in words a reader can be shown. */
export type PolishReason = "names" | "rules" | "longer" | "shorter" | "sentences" | "review" | "lineEdit" | "critique" | "revision" | "verse";

/** What came of a critique: nothing to do, a revision kept, or a revision dropped because it broke a rule the first draft kept. */
export type CritiqueOutcome = "kept" | "patched" | "patchDropped" | "revised" | "revisionDropped" | "revisionFailed";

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
  const metred = withMetre(voiced.brief, input.config, input.random);
  if (wantsVerse(metred)) input.onMetre?.(metred.verseMetre ?? null);
  const run = { ...input, brief: metred };
  const examples =
    input.examples === false
      ? []
      : pickExamplePassages({
          locale: input.config.contentLocale,
          ageRangeId: input.config.ageRangeId,
          voiceId: voiced.voiceId,
          verse: wantsVerse(metred),
          random: input.random,
        });
  input.onExamples?.(examples);
  const drafted = await writeStoryDraft(run, examples);
  // Who is in the story is read while it is polished, on the time left.
  const reading = readDraft(afterDraftInput(run), drafted.story);
  // Stopped, it fails with the polish: that failure is the one reported.
  reading.catch(() => undefined);
  if (!(input.critique || input.review || input.lineEdit || (input.verse && wantsVerse(metred)))) {
    return withFacts(drafted, await reading);
  }
  const summary = emptyPolishSummary();
  // Everything after the first draft runs on the time left: what is out of time is skipped.
  const done = await polished(afterDraftInput(run), examples, drafted, summary);
  input.onSummary?.(summary);
  input.onProgress?.({ phase: "summary", summary });
  const facts = await reading;
  // Read from the draft before the polish: it holds for lines fixed in place,
  // not for a draft the editor had written again. That one is read on its own.
  return summary.revised ? done : withFacts(done, facts);
}

function withFacts(draft: StoryDraft, facts: StoryDraft["facts"] | null): StoryDraft {
  return facts ? { ...draft, facts } : draft;
}

/** The reading of a finished draft, or null when none was asked for or it failed or ran out of time. */
async function readDraft(input: GenerateStoryDraftInput, story: string): Promise<StoryDraft["facts"] | null> {
  const ask = input.readFacts;
  if (!ask) return null;
  const { step } = ask;
  try {
    const call = () =>
      analyzeStory({
        story,
        config: { ...input.config, textModel: { provider: step.provider, id: step.model } },
        creds: step.creds,
        model: step.model,
        ...(input.signal ? { signal: input.signal } : {}),
        ...(input.prompts ? { prompts: input.prompts } : {}),
        ...(ask.previousAnchors ? { previousAnchors: ask.previousAnchors } : {}),
      });
    const read = await (step.run ? step.run(call) : call());
    return { ...read, model: step.model };
  } catch (err) {
    if (runStopped(input)) throw err;
    console.warn(`Story reading skipped: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/** The brief with a metre for a rhyming book: the one already set stands; otherwise one of the band's (a calm one for bedtime). */
export function withMetre(brief: StoryBrief, config: Pick<BookConfig, "ageRangeId">, random?: () => number): StoryBrief {
  if (!wantsVerse(brief) || isMetreId(brief.verseMetre)) return brief;
  const metre = pickMetre(config.ageRangeId, { bedtime: brief.details?.bedtime?.on === true, random });
  return metre ? { ...brief, verseMetre: metre.id } : brief;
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
        memory: input.ideaMemory,
      });
    const pitched = await timed(input, "premise", () => (step.run ? step.run(call) : call()));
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
 * The editor's critique, the review and the line edit, all run at the same
 * time on the finished draft, so the parent waits for the slowest of them, not
 * their sum. None can cost the parent their story: a step that fails or
 * returns nothing leaves the draft as written.
 *
 * Their fixes then land in order, each set only if the draft's own checks
 * (names, the parent's rules, the length, sentences) are no worse: the
 * editor's (the story), then the review's (the rules), then the line edits
 * (the words), each on the story the step before left. A fix whose line an
 * earlier step already changed no longer matches and is dropped.
 *
 * When the editor asks for a revision instead, the writer writes the whole
 * draft once more with the notes, streamed like the repair pass; it replaces
 * the first draft only if it is no worse by the same checks, and then gets its
 * own review and line edit (the ones made on the first draft no longer fit).
 */
async function polished(
  input: GenerateStoryDraftInput,
  examples: readonly ExamplePassage[],
  draft: StoryDraft,
  summary: PolishSummary,
): Promise<StoryDraft> {
  const { brief, config, signal, prompts, onProgress, onReview, onLineEdit, onCritique, onVerse } = input;
  const reason: PolishReason = input.critique ? "critique" : input.lineEdit ? "lineEdit" : input.review ? "review" : "verse";
  onProgress?.({ phase: "polishing", reason });
  const step = async <T,>(name: StoryStepId, model: StoryStepModel | undefined, call: (m: StoryStepModel) => Promise<T>): Promise<T | null> => {
    if (!model) return null;
    try {
      return await timed(input, name, () => (model.run ? model.run(() => call(model)) : call(model)));
    } catch (err) {
      if (runStopped(input)) throw err;
      console.warn(`Story ${name} skipped: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  };
  const base = { story: draft.story, brief, config, signal, prompts };
  const pronounce = input.verse?.pronounce ?? null;
  const verseBook = wantsVerse(brief);
  // A rhyming book is never written whole again (it would cost the parent minutes): its editor fixes lines.
  const patchOnly = verseBook;
  // The verse editor runs only when code hears a rhyme or a beat to fix.
  const verseCheck = verseBook && input.verse ? checkVerse(draft.story, { locale: config.contentLocale ?? "en-US", pronounce }) : null;
  const verseNeeded = Boolean(verseCheck?.verse && verseTargets(verseCheck).length > 0);
  const [critique, review, proposals, verse] = await Promise.all([
    step("critique", input.critique, (m) =>
      critiqueStoryDraft({ ...base, provider: m.provider, model: m.model, creds: m.creds, ...(patchOnly ? { patchOnly } : {}) }),
    ),
    step("review", input.review, (m) => reviewStoryDraft({ ...base, provider: m.provider, model: m.model, creds: m.creds })),
    step("lineEdit", input.lineEdit, (m) => proposeLineEdits({ ...base, provider: m.provider, model: m.model, creds: m.creds, commonWords: input.lineEdit?.commonWords })),
    verseNeeded
      ? step("verse", input.verse, (m) => proposeVerseFixes({ ...base, provider: m.provider, model: m.model, creds: m.creds, pronounce }))
      : Promise.resolve(null),
  ]);

  const { craft } = buildStoryDraftPrompt(config, brief, prompts);
  const issues = (story: string) => issueScore(inspectDraft(story, brief, craft.structure, config.contentLocale));
  const verseFault = verseBook
    ? (text: string) => verseFaultScore(checkVerse(text, { locale: config.contentLocale ?? "en-US", pronounce }))
    : undefined;

  if (critique && input.critique && !patchOnly && critiqueAsksRevision(critique)) {
    const revised = await revisedDraft(input, examples, draft, critique);
    if (revised) {
      summary.revised = true;
      // The review and line edit were made on the first draft: the revision gets its own.
      return input.review || input.lineEdit || (input.verse && verseBook)
        ? polished({ ...input, critique: undefined }, examples, revised, summary)
        : revised;
    }
  }

  let story = draft.story;
  if (critique && (patchOnly || !critiqueAsksRevision(critique))) {
    const patched = applyCritiqueChanges(story, critique, { patchOnly });
    // In verse the editor's lines must also keep the rhymes and the beat.
    const keep =
      patched.applied > 0 &&
      issues(patched.story) <= issues(story) &&
      (!verseFault || verseFault(patched.story) <= verseFault(story));
    onCritique?.(critique, keep ? "patched" : critique.changes.length > 0 ? "patchDropped" : "kept");
    if (keep) {
      story = patched.story;
      summary.editorFixes += patched.applied;
    }
  }
  if (review) {
    onReview?.(review);
    if (review.applied > 0 && review.changes?.length) {
      const fixed = applyExactFixes(story, review.changes, REVIEW_MAX_CHANGED_SHARE);
      if (fixed.applied > 0 && issues(fixed.story) <= issues(story)) {
        story = fixed.story;
        summary.reviewFixes += fixed.applied;
      }
    }
  }
  if (verse) {
    const fixed = applyVerseFixes(story, verse.fixes, { locale: config.contentLocale ?? "en-US", pronounce, issues });
    onVerse?.({ ...fixed, flagged: verse.check.problems.length });
    story = fixed.story;
    summary.verseFixes += fixed.kept.length;
  }
  if (proposals) {
    const edited = applyLineEdits(story, proposals, { brief, structure: craft.structure, locale: config.contentLocale, verseFault });
    onLineEdit?.(edited);
    story = edited.story;
    summary.lineEdits += edited.applied;
  }
  return story === draft.story ? draft : { ...draft, story };
}

/** The draft written once more with the editor's notes, or null when it fails or breaks a rule the first draft kept. */
async function revisedDraft(
  input: GenerateStoryDraftInput,
  examples: readonly ExamplePassage[],
  draft: StoryDraft,
  critique: StoryCritique,
): Promise<StoryDraft | null> {
  const step = input.critique!;
  const { brief, config, signal, prompts, onProgress, onCritique } = input;
  onProgress?.({ phase: "polishing", reason: "revision" });
  const revision = { previousDraft: draft.story, editorNotes: editorNotesText(critique) };
  let revised: StoryDraft;
  try {
    const call = () => writeAttempt(input, examples, { revision }, follower(onProgress));
    revised = await timed(input, "revision", () => (step.runRevision ? step.runRevision(call) : call()));
  } catch (err) {
    if (runStopped(input)) throw err;
    console.warn(`Story revision skipped: ${err instanceof Error ? err.message : String(err)}`);
    onCritique?.(critique, "revisionFailed");
    return null;
  }
  const { craft } = buildStoryDraftPrompt(config, brief, prompts);
  const issues = (story: string) => issueScore(inspectDraft(story, brief, craft.structure, config.contentLocale));
  const keep = revised.story.trim().length > 0 && issues(revised.story) <= issues(draft.story);
  onCritique?.(critique, keep ? "revised" : "revisionDropped");
  return keep ? revised : null;
}

/** Follow a structured answer as it is written, reporting each new title or story text once. */
function follower(onProgress: GenerateStoryDraftInput["onProgress"]): ((raw: string) => void) | undefined {
  if (!onProgress) return undefined;
  let last = "";
  return (raw: string) => {
    const partial = partialStoryDraft(raw);
    const key = `${partial.title}\u0000${partial.story}`;
    if (key === last) return;
    last = key;
    onProgress({ phase: "writing", ...partial });
  };
}

/** Follow the writer's thinking: each new, parent-safe headline once. */
function thinker(onProgress: NonNullable<GenerateStoryDraftInput["onProgress"]>): (thoughts: string) => void {
  let last = "";
  return (thoughts: string) => {
    const headline = thoughtHeadline(thoughts);
    if (!headline || headline === last) return;
    last = headline;
    onProgress({ phase: "thinking", headline });
  };
}

/** One call to the writer: the first draft, a repair, or a revision after the critique. */
async function writeAttempt(
  input: GenerateStoryDraftInput,
  examples: readonly ExamplePassage[],
  extra: { repairInstruction?: string; revision?: { previousDraft: string; editorNotes: string } },
  follow?: (raw: string) => void,
): Promise<StoryDraft> {
  const { brief, config, creds, model, signal, prompts } = input;
  const provider = getTextProvider(config.textModel!.provider);
  const { system, user } = buildStoryDraftPrompt(config, brief, prompts, extra.repairInstruction, {
    examples,
    ...(extra.revision ? { revision: extra.revision } : {}),
  });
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
        ...(follow && input.onProgress ? { onThought: thinker(input.onProgress) } : {}),
      }),
    { signal },
  );
  const title = result.title.trim();
  return {
    title,
    story: restoreModelLineBreaks(result.story).trim(),
    subtitles: cleanSubtitleIdeas(result.subtitles, title),
  };
}

async function writeStoryDraft(input: GenerateStoryDraftInput, examples: readonly ExamplePassage[] = []): Promise<StoryDraft> {
  const { brief, config, prompts, onProgress } = input;
  const { craft } = buildStoryDraftPrompt(config, brief, prompts);
  const writer = <T,>(kind: "write" | "repair", fn: () => Promise<T>) =>
    timed(input, kind, () => (input.writerRun ? input.writerRun(kind, fn) : fn()));
  const inspect = (story: string) => inspectDraft(story, brief, craft.structure, config.contentLocale);
  const first = await writer("write", () => writeAttempt(input, examples, {}, follower(onProgress)));
  const firstIssues = inspect(first.story);
  if (!firstIssues.repairInstruction) return first;
  onProgress?.({ phase: "polishing", reason: polishReason(firstIssues, first.story, craft.structure.maxWords) });
  // The repair runs on the time left: out of time, the first draft stands.
  const repairInput = afterDraftInput(input);

  // First, fix only the lines that miss, in seconds, instead of writing it all again.
  const verse = wantsVerse(brief);
  let best = first;
  let bestIssues = firstIssues;
  const fixed = await fixedDraft(repairInput, first, firstIssues.repairInstruction);
  if (fixed) {
    const fixedIssues = inspect(fixed.story);
    if (issueScore(fixedIssues) < issueScore(firstIssues)) {
      best = fixed;
      bestIssues = fixedIssues;
    }
  }
  if (!needsRewrite(bestIssues, verse)) return best;

  // Then one whole repair pass, and keep whichever attempt is closer to the
  // rules — a second miss is still a perfectly readable story, and a third
  // call would cost more than the difference is worth.
  let second: StoryDraft;
  try {
    second = await writer("repair", () =>
      writeAttempt(repairInput, examples, { repairInstruction: bestIssues.repairInstruction }, follower(onProgress)),
    );
  } catch (err) {
    if (runStopped(input)) throw err;
    console.warn(`Story repair skipped: ${err instanceof Error ? err.message : String(err)}`);
    return best;
  }
  const secondIssues = inspect(second.story);
  return issueScore(secondIssues) <= issueScore(bestIssues) ? second : best;
}

/**
 * The draft with its misses fixed in place by the repair model, or null when
 * there is none, it fails, changes nothing, or (in verse) costs rhymes or the beat.
 */
async function fixedDraft(input: GenerateStoryDraftInput, draft: StoryDraft, problems: string): Promise<StoryDraft | null> {
  const step = input.fix;
  if (!step) return null;
  const { brief, config, signal, prompts } = input;
  try {
    const call = () =>
      fixStoryDraft({ story: draft.story, brief, config, problems, provider: step.provider, model: step.model, creds: step.creds, signal, prompts });
    const result = await timed(input, "repair", () => (step.run ? step.run(call) : call()));
    if (result.applied === 0) return null;
    if (wantsVerse(brief)) {
      const pronounce = input.verse?.pronounce ?? null;
      const fault = (text: string) => verseFaultScore(checkVerse(text, { locale: config.contentLocale ?? "en-US", pronounce }));
      if (fault(result.story) > fault(draft.story)) return null;
    }
    return { ...draft, story: result.story };
  } catch (err) {
    if (runStopped(input)) throw err;
    console.warn(`Story fix skipped: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
