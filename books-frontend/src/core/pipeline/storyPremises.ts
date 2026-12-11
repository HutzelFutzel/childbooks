/**
 * Premises: the story idea, decided before the story is written.
 *
 * One call that invents the idea and writes the words at once returns the most
 * likely story for the brief, and the same one next time. Separating the two
 * makes room for divergence where it is cheap: a fast model pitches a few
 * premises, each from a different angle dealt by code (`premiseAngles.ts`),
 * and only then does the strongest model write one of them.
 *
 * The parent can pick a premise from idea cards in the chat (`brief.premise`).
 * When they don't, the draft pipeline pitches its own and picks one at random
 * among the ones the pitcher rated highest, so the choice is good and still
 * different from book to book. A parent who told us the plot in their own
 * words ("about") is never given someone else's idea.
 */
import { recentAngleIds, recentTitles, type StoryIdeaMemory } from "../story/ideaMemory";
import { z } from "zod";
import { getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
import type { ProviderId } from "../config/options";
import type { BookConfig, StoryBrief, StoryPremise } from "../types";
import type { PromptContext } from "../prompts/context";
import { buildStoryPremisePrompt } from "../prompts/story";
import { dealPremiseAngles } from "../story/premiseAngles";
import { storyPremiseSchema } from "../story/brief";
import { withRetry } from "./retry";

/** Premise cards shown in the chat at once. */
export const PREMISE_CARDS = 3;
/** Premises pitched when the pipeline picks one itself: enough to choose from, few enough to stay quick. */
export const PREMISES_FOR_PICK = 4;

const pitchSchema = z.object({
  premises: z
    .array(
      z.object({
        angle: z.string().default(""),
        title: z.string().default(""),
        hook: z.string().default(""),
        want: z.string().default(""),
        obstacle: z.string().default(""),
        turn: z.string().default(""),
        ending: z.string().default(""),
        refrain: z.string().optional(),
        appeal: z.number().optional(),
      }),
    )
    .default([]),
});

export interface PitchedPremise extends StoryPremise {
  /** The pitcher's own 1–5 guess at how much a child would want it again. */
  appeal: number;
}

export interface GenerateStoryPremisesInput {
  brief: StoryBrief;
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale">;
  count: number;
  provider: ProviderId;
  model: string;
  creds: ProviderCredentials;
  signal?: AbortSignal;
  prompts?: PromptContext;
  random?: () => number;
  /** What this family was pitched lately: fresh angles come first, and the titles are not repeated. */
  memory?: StoryIdeaMemory | null;
}

export { wantsPitchedPremise } from "../story/brief";

/** Pitch `count` premises, one per dealt angle. Invalid or duplicate ones are dropped. */
export async function generateStoryPremises(input: GenerateStoryPremisesInput): Promise<PitchedPremise[]> {
  const { brief, config, count, provider, model, creds, signal, prompts, random, memory } = input;
  const angles = dealPremiseAngles(config.ageRangeId, count, random, recentAngleIds(memory));
  if (angles.length === 0) return [];
  const { system, user } = buildStoryPremisePrompt(config, brief, angles, prompts, recentTitles(memory));
  const result = await withRetry(
    () =>
      getTextProvider(provider).generateStructured<z.infer<typeof pitchSchema>>(creds, {
        model,
        schema: pitchSchema,
        schemaName: "story_premises",
        temperature: 1,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        signal,
      }),
    { retries: 1, signal },
  );
  const dealt = new Set(angles.map((a) => a.id));
  // A title the family has already seen is dropped like a duplicate.
  const seen = new Set<string>(recentTitles(memory).map((title) => title.toLocaleLowerCase()));
  const out: PitchedPremise[] = [];
  for (const raw of result.premises) {
    const parsed = storyPremiseSchema.safeParse({
      ...raw,
      angle: dealt.has(raw.angle) ? raw.angle : undefined,
      refrain: raw.refrain?.trim() ? raw.refrain.trim().slice(0, 200) : undefined,
      title: raw.title.trim().slice(0, 120),
    });
    if (!parsed.success) continue;
    const key = parsed.data.title.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const appeal = typeof raw.appeal === "number" && Number.isFinite(raw.appeal) ? Math.min(5, Math.max(1, raw.appeal)) : 3;
    out.push({ ...stripUndefined(parsed.data), appeal });
    if (out.length === count) break;
  }
  return out;
}

function stripUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

/**
 * The premise the pipeline writes when the parent did not pick one: at random
 * among those rated within one point of the best, so a weak pitch is never
 * chosen and the strongest is not chosen every time.
 */
export function pickPremise(premises: readonly PitchedPremise[], random: () => number = Math.random): StoryPremise | null {
  if (premises.length === 0) return null;
  const best = Math.max(...premises.map((p) => p.appeal));
  const pool = premises.filter((p) => p.appeal >= best - 1);
  const chosen = pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!;
  return asPremise(chosen);
}

/** A pitched premise as it is kept on the brief (without the pitcher's score). */
export function asPremise(pitched: PitchedPremise): StoryPremise {
  const premise: Partial<PitchedPremise> = { ...pitched };
  delete premise.appeal;
  return premise as StoryPremise;
}
