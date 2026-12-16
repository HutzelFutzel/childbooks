/**
 * The judge: a senior picture-book editor reads a finished story and scores it.
 *
 * It runs on another provider's model by default, so a model never grades its
 * own writing. Every score is anchored: 3 is a competent but generic story, the
 * kind a machine writes by default; 5 is what an award-winning author does. The
 * judge quotes the lines it means, so a score can be checked by reading them.
 *
 * A second call reads every story written for one brief side by side and says
 * how different they really are. Sameness is invisible one story at a time.
 */
import { z } from "zod";
import type { TextProvider, ProviderCredentials } from "../../books-frontend/src/core/providers/types";

export const CRITERIA = {
  originality:
    "ORIGINAL PREMISE. 1: the first idea anyone would have (a lost toy found, a brave day that turns out fine, a friend who learns to share) told the expected way. 3: a familiar idea with one fresh element. 5: a premise with a hook you could pitch in one sentence and an editor would ask for, specific to this child and this brief.",
  wordCraft:
    "WORD CRAFT. 1: generic nouns, stacked adjectives and adverbs, stock phrases (giggled, sparkly, heart swelled, suddenly, a big smile). 3: clean and clear but plain; nothing you would remember. 5: precise verbs and nouns, fresh images drawn from a child's world, delicious words, every word earning its place: lines a parent would quote.",
  readAloud:
    "READ-ALOUD SOUND. 1: monotonous sentences of the same length, clumsy to say. 3: reads smoothly. 5: a rhythm that performs itself: varied sentence length, the funny or strong word at the end of the line, sound play, a refrain that lands, voices to do.",
  voice:
    "VOICE AND CHARACTER. 1: no narrator personality; characters sound alike. 3: some warmth. 5: an unmistakable narrator voice, and each character speaks and behaves so they could only be themselves.",
  structure:
    "STRUCTURE AND ENDING. 1: events in a row with no build; the ending stops or explains. 3: a clear arc and a pleasant ending. 5: escalation, page-turn moments, a climax, and a last line that lands as a callback, reversal or quiet button that makes you want to read it again.",
  agency:
    "THE CHILD DRIVES IT. 1: an adult or luck solves the problem, or there is no problem where one was needed. 3: the hero participates. 5: the hero's own choice, idea or flaw causes the outcome. (For the youngest bands, where no plot is required, score how actively the child is engaged on every page.)",
  restraint:
    "SHOW, DON'T TELL. 1: feelings named and morals spelled out ('she learned that friendship is the greatest treasure'). 3: some showing. 5: feelings shown through action and detail, no stated moral, room left for the pictures and for the child to infer.",
  ageFit:
    "RIGHT FOR THE AGE. 1: too hard, too long, too scary or too babyish for this band. 3: suitable. 5: pitched exactly to this age's listening and reading level while never writing down to the child.",
  brief:
    "TRUE TO THE BRIEF. 1: names, facts or wishes from the brief are missing or changed, or a leave-out appears. 3: all present. 5: every fact and wish is woven in so naturally it feels like the story was always about them.",
  overall:
    "OVERALL. 1: unpublishable. 3: a competent but generic story nobody would remember. 5: a story an experienced picture-book editor would be proud to publish and a family would ask for every night.",
} as const;

export type CriterionId = keyof typeof CRITERIA;
export const CRITERION_IDS = Object.keys(CRITERIA) as CriterionId[];

const score = z.object({
  score: z.number().int().min(1).max(5),
  evidence: z.string(),
});

const JudgeSchema = z.object({
  originality: score,
  wordCraft: score,
  readAloud: score,
  voice: score,
  structure: score,
  agency: score,
  restraint: score,
  ageFit: score,
  brief: score,
  overall: score,
  /** 0 when the story is prose; else how well the verse scans and rhymes. */
  verse: z.object({ score: z.number().int().min(0).max(5), evidence: z.string() }),
  bestLine: z.string(),
  weakestLines: z.array(z.string()),
  topFixes: z.array(z.string()),
});

export type JudgeVerdict = z.infer<typeof JudgeSchema>;

const SYSTEM = [
  "You are a senior children's-book editor with decades of experience acquiring and editing award-winning picture books and early readers. You review a manuscript for a personalised book.",
  "Score each criterion from 1 to 5 using its anchors exactly. Be strict: 3 means competent but generic, and most machine-written stories are not better than that. A 4 or 5 must be earned by something specific you can quote.",
  "For each criterion give one or two sentences of evidence that quote the manuscript.",
  "VERSE: if the story is set in verse, score 1–5 how well it scans (a steady metre a parent can read aloud without stumbling) and rhymes (true rhymes, no twisted word order or filler words forced by a rhyme). If it is prose, score 0.",
  "Then quote the single best line, quote up to three of the weakest lines, and list the three changes that would most improve this manuscript, most important first.",
  "",
  "CRITERIA:",
  ...CRITERION_IDS.map((id) => `- ${id}: ${CRITERIA[id]}`),
].join("\n");

export async function judgeStory(input: {
  provider: TextProvider;
  creds: ProviderCredentials;
  model: string;
  readerLabel: string;
  language: string;
  briefSummary: string;
  title: string;
  story: string;
}): Promise<JudgeVerdict> {
  const user = [
    `READER: ${input.readerLabel}. BOOK LANGUAGE: ${input.language}.`,
    `\nWHAT THE PARENT ASKED FOR:\n${input.briefSummary}`,
    `\nTITLE: ${input.title}`,
    `\nTHE MANUSCRIPT (a blank line marks a possible page turn):\n${input.story}`,
  ].join("\n");
  return input.provider.generateStructured(input.creds, {
    model: input.model,
    schemaName: "story_review",
    schema: JudgeSchema,
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: user },
    ],
    // Room for thinking: on Gemini it counts against this budget, and a cut-off answer is not JSON.
    maxOutputTokens: 32_000,
  });
}

const VarietySchema = z.object({
  score: z.number().int().min(1).max(5),
  repeated: z.array(z.string()),
  evidence: z.string(),
});

export type VarietyVerdict = z.infer<typeof VarietySchema>;

const VARIETY_SYSTEM = [
  "You are a senior children's-book editor. Several manuscripts below were written independently for the SAME request. A parent who asked twice should get two genuinely different books.",
  "Score how different they are, from 1 to 5. 1: the same story retold (same premise, same beats, same ending, often the same phrases). 3: different surface details on the same skeleton (the problem, the turning point or the ending repeats). 5: each has its own premise, shape, voice and ending; you could not tell they came from one request.",
  "List what repeats across them (premise elements, beats, images, phrases, endings, titles), most striking first, and give one or two sentences of evidence.",
].join("\n");

export async function judgeVariety(input: {
  provider: TextProvider;
  creds: ProviderCredentials;
  model: string;
  briefSummary: string;
  stories: { title: string; story: string }[];
}): Promise<VarietyVerdict> {
  const user = [
    `THE REQUEST:\n${input.briefSummary}`,
    ...input.stories.map((s, i) => `\n=== MANUSCRIPT ${i + 1}: ${s.title} ===\n${s.story}`),
  ].join("\n");
  return input.provider.generateStructured(input.creds, {
    model: input.model,
    schemaName: "story_variety",
    schema: VarietySchema,
    messages: [
      { role: "system", content: VARIETY_SYSTEM },
      { role: "user", content: user },
    ],
    maxOutputTokens: 16_000,
  });
}
