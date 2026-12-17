/**
 * The vision critic: a picture-book art director looks at finished spreads and
 * scores them.
 *
 * It runs on a vision-capable text model of another provider than the one that
 * drew the pictures, so a model never grades its own work, and it goes through
 * the provider adapters' `generateStructured` with images, as the binding pass
 * does. Scores are anchored like the page-plan judge (3 = competent but
 * generic, 5 = an award-winning picture book), carry evidence, and every score
 * below 3 names its defect so defects can be counted.
 *
 * Three calls: one per spread, one per book (the contact sheet), and a blind
 * pairwise comparison of two books of the same story.
 *
 * Schemas follow the adapters' rules: every field required, short enums, flat
 * objects, so they stay strict on OpenAI and accepted by Gemini.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { InputImage, ProviderCredentials, TextProvider } from "../../books-frontend/src/core/providers/types";

// ── Criteria ─────────────────────────────────────────────────────────────────

export const SPREAD_CRITERIA = {
  legibility:
    "LEGIBILITY. 1: words are hard to read where they sit (busy or same-tone picture behind them, too small, cut by the edge or the binding). 3: readable with some effort somewhere. 5: every word reads at a glance, as in a well-set shop book.",
  followsPlan:
    "FOLLOWS ITS PLAN. 1: the picture shows a different moment, misses who must be there, or shows who must be hidden. 3: the moment is right but the planned camera or framing is ignored. 5: the moment, who is (and is not) in the frame, and the camera are all as planned.",
  inventedProps:
    "NOTHING INVENTED. 1: things that matter to a reader are drawn that the words, the plan, the cast and the place do not have (a second cat, a toy nobody mentioned, a sign with letters, a duplicated character). 3: one small stray thing. 5: everything in the picture belongs; only neutral background detail is added.",
  consistency:
    "CONSISTENCY WITH THE SHEETS. 1: a character or place clearly differs from its reference sheet (other clothes, hair, colours, species, proportions). 3: small drifts. 5: everyone and everything matches the sheets; only pose, expression and camera change.",
  ageFit:
    "RIGHT FOR THE AGE. 1: far too busy, unclear or unsuitable for this reader. 3: suitable. 5: pitched exactly: one bold clear subject for babies and toddlers, richer scenes worth searching for older readers.",
  craft:
    "CRAFT. 1: looks machine-made (stiff poses, posed like a reference sheet, flat staging, muddled composition). 3: competent but generic. 5: would look at home in a shop-bought picture book: expressive bodies and faces, a composition that leads the eye, a clear focal point.",
} as const;

export const BOOK_CRITERIA = {
  variety:
    "VARIETY. 1: page after page shows the same framing, distance and staging. 3: distance changes now and then. 5: distance, angle, viewpoint and composition change on purpose; neighbouring spreads never look alike unless a repeat is clearly deliberate.",
  rhythm:
    "RHYTHM. 1: every spread carries the same weight. 3: reasonable. 5: busy and quiet spreads alternate, the high point gets the biggest, boldest picture, and the ending settles.",
  consistency:
    "CONSISTENCY ACROSS THE BOOK. 1: characters, places or the art style drift from page to page. 3: small drifts. 5: one book, one look: everyone recognisable on every page, places keep their layout, the style never wavers.",
  cover:
    "COVER. 1: unclear or unrelated to the inside. 3: decent. 5: one strong idea that reads from across a room, a title that is part of the design, and a promise the inside keeps.",
  overall:
    "OVERALL. 1: a broken book. 3: competent but generic; nobody would remember it. 5: it would stand on a bookshop shelf next to professionally made picture books and not look out of place.",
} as const;

export type SpreadCriterion = keyof typeof SPREAD_CRITERIA;
export type BookCriterion = keyof typeof BOOK_CRITERIA;
export const SPREAD_CRITERION_IDS = Object.keys(SPREAD_CRITERIA) as SpreadCriterion[];
export const BOOK_CRITERION_IDS = Object.keys(BOOK_CRITERIA) as BookCriterion[];

export const DEFECT_KINDS = [
  "illegible-text",
  "invented-prop",
  "duplicate-character",
  "missing-character",
  "hidden-shown",
  "off-model-character",
  "off-model-place",
  "ignored-camera",
  "same-as-neighbour",
  "painted-text",
  "stiff-pose",
  "too-busy",
  "other",
] as const;
export type DefectKind = (typeof DEFECT_KINDS)[number];

const score = z.object({ score: z.number().int().min(1).max(5), evidence: z.string() });
const defect = z.object({ page: z.string(), kind: z.enum(DEFECT_KINDS), note: z.string() });

const SpreadSchema = z.object({
  legibility: score,
  followsPlan: score,
  inventedProps: score,
  consistency: score,
  ageFit: score,
  craft: score,
  defects: z.array(defect),
});
export type SpreadVerdict = z.infer<typeof SpreadSchema>;

const BookSchema = z.object({
  variety: score,
  rhythm: score,
  consistency: score,
  cover: score,
  overall: score,
  defects: z.array(defect),
  topFixes: z.array(z.string()),
});
export type BookVerdict = z.infer<typeof BookSchema>;

const PAIR_WINNER = ["A", "B", "tie"] as const;
const pairPick = z.object({ winner: z.enum(PAIR_WINNER), why: z.string() });
const PairSchema = z.object({
  variety: pairPick,
  rhythm: pairPick,
  consistency: pairPick,
  cover: pairPick,
  overall: pairPick,
});
export type PairVerdict = z.infer<typeof PairSchema>;

// ── Prompts ──────────────────────────────────────────────────────────────────

const ROLE =
  "You are a senior art director of picture books with decades of experience, reviewing finished artwork before it goes to print. Be strict: 3 means competent but generic, and most machine-made books are not better than that. A 5 must be earned by something specific you can point to.";

const SPREAD_SYSTEM = [
  ROLE,
  "You see ONE finished spread or page exactly as printed (picture and typeset words), then the reference sheets of the characters, places and objects the plan puts in it. Judge the printed page, not the plan's prose.",
  "Score each criterion 1 to 5 using its anchors exactly, with one or two sentences of evidence. For every score below 3, add a defect naming what is wrong and where (page number as given). List every invented thing that matters as its own defect.",
  "The art style was chosen by the parent and is not yours to criticise; judge how well it is executed.",
  "",
  "CRITERIA:",
  ...SPREAD_CRITERION_IDS.map((id) => `- ${id}: ${SPREAD_CRITERIA[id]}`),
].join("\n");

const BOOK_SYSTEM = [
  ROLE,
  "You see the whole book on one contact sheet: the cover first, then every spread in reading order, each labelled with its pages. Judge the book as a whole, as a reader turning its pages meets it.",
  "Score each criterion 1 to 5 using its anchors exactly, with evidence that names pages. For every score below 3 add a defect. Then list the three changes that would most improve this book, most important first.",
  "The art style was chosen by the parent and is not yours to criticise.",
  "",
  "CRITERIA:",
  ...BOOK_CRITERION_IDS.map((id) => `- ${id}: ${BOOK_CRITERIA[id]}`),
].join("\n");

const PAIR_SYSTEM = [
  ROLE,
  "You see two books made from the same story, words and cast, each on one contact sheet: book A first, then book B. They differ only in how they were made. For each criterion say which book is better (A, B, or tie when you honestly cannot choose) and why, naming pages.",
  "",
  "CRITERIA:",
  ...BOOK_CRITERION_IDS.map((id) => `- ${id}: ${BOOK_CRITERIA[id]}`),
].join("\n");

/** A version of the critic's instructions, stored with every verdict so a changed critic is never compared with an old one. */
export const CRITIC_VERSION = createHash("sha256").update([SPREAD_SYSTEM, BOOK_SYSTEM, PAIR_SYSTEM].join("\n---\n")).digest("hex").slice(0, 12);

// ── Calls ────────────────────────────────────────────────────────────────────

export interface CriticModel {
  provider: TextProvider;
  creds: ProviderCredentials;
  model: string;
}

export interface SpreadInput {
  /** "page 3", "pages 4–5", "front cover". */
  pages: string;
  reader: string;
  /** The page's words as printed, per language. */
  words: string;
  /** What the plan asked the picture to show. */
  plan: string;
  /** The printed spread. */
  image: InputImage;
  /** Reference sheets of whoever and whatever the plan puts in the frame. */
  sheets: InputImage[];
  /** Owner-rated examples for this critic, as worked anchors (optional). */
  examples?: { image: InputImage; note: string }[];
}

export async function critiqueSpread(critic: CriticModel, input: SpreadInput): Promise<SpreadVerdict> {
  const examples = input.examples ?? [];
  const user = [
    `READER: ${input.reader}.`,
    `THIS IS: ${input.pages}.`,
    `\nTHE WORDS ON IT:\n${input.words || "(none — a wordless page)"}`,
    `\nTHE PLAN FOR ITS PICTURE:\n${input.plan}`,
    examples.length
      ? `\nThe book's owner rated these earlier spreads; use their notes to calibrate your taste, not to judge this spread by them:\n${examples.map((e, i) => `Example ${i + 1}: ${e.note}`).join("\n")}`
      : "",
    `\nThe images follow: first the printed ${input.pages}${input.sheets.length ? ", then the reference sheets" : ""}${examples.length ? ", then the owner's examples" : ""}.`,
  ].join("\n");
  return critic.provider.generateStructured(critic.creds, {
    model: critic.model,
    schemaName: "spread_review",
    schema: SpreadSchema,
    messages: [
      { role: "system", content: SPREAD_SYSTEM },
      { role: "user", content: user },
    ],
    images: [
      { ...input.image, label: `The printed ${input.pages}` },
      ...input.sheets,
      ...examples.map((e, i) => ({ ...e.image, label: `Owner's example ${i + 1}` })),
    ],
    maxOutputTokens: 16_000,
  });
}

export interface BookInput {
  reader: string;
  story: string;
  artDirection: string;
  contactSheet: InputImage;
}

export async function critiqueBook(critic: CriticModel, input: BookInput): Promise<BookVerdict> {
  const user = [
    `READER: ${input.reader}.`,
    `\nTHE STORY:\n${input.story}`,
    `\nART DIRECTION NOTES FOR THE WHOLE BOOK: ${input.artDirection || "(none)"}`,
    "\nThe contact sheet follows.",
  ].join("\n");
  return critic.provider.generateStructured(critic.creds, {
    model: critic.model,
    schemaName: "book_review",
    schema: BookSchema,
    messages: [
      { role: "system", content: BOOK_SYSTEM },
      { role: "user", content: user },
    ],
    images: [{ ...input.contactSheet, label: "The whole book" }],
    maxOutputTokens: 16_000,
  });
}

/**
 * Which of two books is better. The caller shuffles them (`flip`) so the
 * critic's habit of preferring the first or second never favours one side;
 * the verdict comes back in the caller's order.
 */
export async function comparePair(
  critic: CriticModel,
  input: { reader: string; story: string; first: InputImage; second: InputImage; flip: boolean },
): Promise<PairVerdict> {
  const [a, b] = input.flip ? [input.second, input.first] : [input.first, input.second];
  const verdict = await critic.provider.generateStructured(critic.creds, {
    model: critic.model,
    schemaName: "book_pair",
    schema: PairSchema,
    messages: [
      { role: "system", content: PAIR_SYSTEM },
      { role: "user", content: `READER: ${input.reader}.\n\nTHE STORY:\n${input.story}\n\nBook A's contact sheet follows, then book B's.` },
    ],
    images: [
      { ...a, label: "Book A" },
      { ...b, label: "Book B" },
    ],
    maxOutputTokens: 16_000,
  });
  if (!input.flip) return verdict;
  const swap = (p: z.infer<typeof pairPick>) => ({ ...p, winner: p.winner === "A" ? ("B" as const) : p.winner === "B" ? ("A" as const) : p.winner });
  return Object.fromEntries(Object.entries(verdict).map(([k, v]) => [k, swap(v)])) as PairVerdict;
}
