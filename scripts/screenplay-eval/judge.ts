/**
 * The judge: a picture-book editor reads a finished page plan and scores it.
 *
 * It runs on a different model from the one that wrote the plan, so a model
 * never grades its own work. Every score is anchored: 3 is a competent but
 * generic plan, 5 is what an award-winning picture book does. The judge sees the
 * pages as a reader meets them, left and right, with the page turns marked,
 * because that is where a picture book's drama lives.
 */
import { z } from "zod";
import { paginate } from "../../books-frontend/src/core/pipeline/pagination";
import type { TextProvider, ProviderCredentials } from "../../books-frontend/src/core/providers/types";
import type { Anchor, BookConfig, ScreenplayDoc } from "../../books-frontend/src/core/types";

export const CRITERIA = {
  pageTurns:
    "PAGE TURNS. The turn of the page is the book's main dramatic device. 1: questions and their answers face each other, so the turn hides nothing. 3: most turns fall at sensible places but few are used for surprise. 5: every setup sits before a turn and every reveal after it, and the reader wants to turn each page.",
  fidelity:
    "PICTURES MATCH THE WORDS. 1: pictures show what the words deny (someone drawn where the words say they are not, a hidden thing shown before its reveal) or leave out who the words put there. 3: mostly faithful with one or two slips. 5: every picture is true to its page, and anything hidden stays hidden (a hint, like a tail, is allowed and good).",
  picturesAdd:
    "PICTURES ADD TO THE WORDS. 1: each brief only restates the page's words. 3: some extra detail. 5: pictures tell what the words leave out: something the reader sees before the character does, a small story in the background, a running visual joke or motif, details worth searching for.",
  variety:
    "VISUAL VARIETY. 1: the same framing and staging on page after page. 3: the distance changes now and then. 5: distance, angle, viewpoint and composition change on purpose, neighbouring pages never look alike, and each choice serves the moment (close for feeling, wide for place, from below for size).",
  rhythm:
    "RHYTHM AND PACING. 1: every page carries the same weight. 3: reasonable pacing. 5: quiet and loud pages alternate, the high point gets the most room (a double spread where spreads are allowed), and the ending settles.",
  arc:
    "EMOTION, LIGHT AND COLOUR. 1: the same mood and light everywhere. 3: the mood follows the words. 5: light and colour carry the emotional arc (it changes at the turning point and comes to rest at the end), and characters' feelings read clearly in faces and bodies.",
  ageFit:
    "RIGHT FOR THE READER'S AGE. 1: too busy, too subtle or unsuitable. 3: suitable. 5: everything is pitched to this age: very clear single subjects and gentle repetition for toddlers, richer scenes and detail for older readers.",
  overall:
    "OVERALL. 1: a broken plan. 3: a competent but generic book that nobody would remember. 5: a plan an experienced picture-book editor would be proud to publish.",
} as const;

export type CriterionId = keyof typeof CRITERIA;
export const CRITERION_IDS = Object.keys(CRITERIA) as CriterionId[];

const score = z.object({
  score: z.number().int().min(1).max(5),
  evidence: z.string(),
});

const JudgeSchema = z.object({
  pageTurns: score,
  fidelity: score,
  picturesAdd: score,
  variety: score,
  rhythm: score,
  arc: score,
  ageFit: score,
  overall: score,
  topFixes: z.array(z.string()),
});

export type JudgeVerdict = z.infer<typeof JudgeSchema>;

const SYSTEM = [
  "You are a senior picture-book editor and art director with decades of experience. You review a page plan (the page-by-page script an illustrator will draw from) before any art is made.",
  "Score each criterion from 1 to 5 using its anchors exactly. Be strict: 3 means competent but generic, and most machine-written plans are not better than that. A 5 must be earned by something specific you can point to.",
  "For each criterion give one or two sentences of evidence that name page numbers. Then list the three changes that would most improve this book, most important first.",
  "Judge only the plan: the story's words are the author's and are not yours to criticise. The art style is chosen elsewhere and is not part of the plan.",
  "",
  "CRITERIA:",
  ...CRITERION_IDS.map((id) => `- ${id}: ${CRITERIA[id]}`),
].join("\n");

/** The plan as a reader meets it: page numbers, sides, page turns, and what each picture shows. */
export function describePlan(doc: ScreenplayDoc, anchors: Anchor[]): string {
  const nameOf = new Map(anchors.map((a) => [a.id, a.name]));
  const pageMap = paginate(doc).pageMap;
  const lines: string[] = [];
  doc.spreads.forEach((s, i) => {
    const pages = pageMap.get(s.id) ?? [i + 1];
    const first = pages[0]!;
    const where =
      s.kind === "spread" ? `pages ${pages.join("–")} (double spread)` : `page ${first} (${first % 2 === 1 ? "right" : "left"})`;
    if (s.placeholder) {
      lines.push(`${where}: blank filler page`);
    } else {
      lines.push(
        [
          `${where}${s.wordless ? " — wordless" : ""}`,
          `  words: ${s.text ? s.text.replace(/\n/g, " / ") : "(none)"}`,
          `  picture: ${s.illustration}`,
          // The planned camera, when the plan has one; the brief itself must carry what the picture adds.
          `  camera: ${s.shot ? `${s.shot.size} shot, ${s.shot.angle === "eye" ? "eye height" : s.shot.angle === "low" ? "looking up" : "looking down"}. ` : ""}${s.layoutNote}`,
          `  drawn: ${s.anchorIds.map((id) => nameOf.get(id)).filter(Boolean).join(", ") || "nobody named"}`,
          ...(s.hints?.length ? [`  shown only in part: ${s.hints.map((h) => `${nameOf.get(h.anchorId)} (${h.hint})`).join("; ")}`] : []),
          ...(s.offstageIds?.length ? [`  named but not in the picture: ${s.offstageIds.map((id) => nameOf.get(id)).join(", ")}`] : []),
          ...(s.continuity ? [`  place and light: ${s.continuity}`] : []),
        ].join("\n"),
      );
    }
    const last = pages[pages.length - 1]!;
    if (last % 2 === 1 && i < doc.spreads.length - 1) lines.push("—— page turn ——");
  });
  return lines.join("\n");
}

export async function judgePlan(input: {
  provider: TextProvider;
  creds: ProviderCredentials;
  model: string;
  doc: ScreenplayDoc;
  anchors: Anchor[];
  config: BookConfig;
  readerLabel: string;
}): Promise<JudgeVerdict> {
  const { doc, anchors, config } = input;
  const spreadRule =
    config.spreadUsage === "single" ? "This book uses single pages only (no double spreads)." : "Double-page spreads are allowed in this book.";
  const user = [
    `READER: ${input.readerLabel}. ${spreadRule}`,
    `\nWHO IS IN THE BOOK:\n${anchors.map((a) => `- ${a.name} [${a.type}]: ${a.description}`).join("\n")}`,
    `\nTHE AUTHOR'S STORY:\n${config.storyText}`,
    `\nART DIRECTION NOTES FOR THE WHOLE BOOK: ${doc.notes}`,
    `\nFRONT COVER: ${doc.frontCover?.illustration ?? "(none)"}`,
    `\nTHE PAGE PLAN (page 1 is a right-hand page; a page turn follows every right-hand page):\n${describePlan(doc, anchors)}`,
  ].join("\n");
  return input.provider.generateStructured(input.creds, {
    model: input.model,
    schemaName: "plan_review",
    schema: JudgeSchema,
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: user },
    ],
    // Room for thinking: on Gemini it counts against this budget, and a cut-off answer is not JSON.
    maxOutputTokens: 32_000,
  });
}
