/**
 * Craft briefs for the story skills: how a master picture-book author makes
 * the change a parent asks for ("shorter", "simpler", "a warmer ending",
 * "smoother to read aloud", "make it rhyme", …).
 *
 * The chips send their label as the instruction, and a parent types the same
 * wishes in their own words, so a brief is matched on the instruction (English
 * and German). The matched briefs go into the edit and rewrite prompts next to
 * the request: the request says what to change, the brief says how to change
 * it well. A request no brief matches is edited as before.
 */

import { languagePack } from "../languages";

export const EDIT_CRAFT_IDS = [
  "rhyme",
  "readAloud",
  "simpler",
  "shorter",
  "longer",
  "warmerEnding",
  "funnier",
  "calmer",
  "lessScary",
  "vivid",
  "nicer",
] as const;
export type EditCraftId = (typeof EDIT_CRAFT_IDS)[number];

export interface EditCraft {
  id: EditCraftId;
  /** English and German ways of asking for it. */
  match: RegExp;
  /** What a master does, for the model. */
  brief: string;
}

// `\b` only knows ASCII letters, so German words are bounded by look-arounds.
const W = (pattern: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, "iu");

export const EDIT_CRAFTS: readonly EditCraft[] = [
  {
    id: "rhyme",
    match: W("rhyme\\w*|rhyming|verse|verses|poem|reim\\w*|gereimt|versen?|gedicht\\w*"),
    brief: [
      "Choose one metre that suits the story and hold it in every line: a bouncy four-beat line with skips (da-da-DUM) for lively stories, a steady da-DUM for calm ones. Count stresses, not syllables, and let every word keep its natural stress.",
      "Rhyme on strong, concrete words at the end of the line. Never twist word order to reach a rhyme, never pick a word only because it rhymes, never pad a line with filler to fill the beat. Full rhymes only, by the rules of the book's language, never near-rhymes.",
      "Couplets (AABB) or a rhyme on the second and fourth line (ABCB). A refrain stanza may return. When a couplet will not rhyme naturally, rewrite both lines, never force one.",
      "Keep every event, name and the ending. Each verse line on its own line, a blank line between stanzas.",
    ].join("\n"),
  },
  {
    id: "readAloud",
    match: W("read[- ]?aloud|read out loud|reads? (?:more )?smooth\\w*|flow\\w*|rhythm\\w*|vorles\\w*|flüssiger|rhythmus|klang"),
    brief: [
      "Hear each line spoken by a tired parent at bedtime. Fix every place the tongue trips: consonant pile-ups, stacked adjectives, clauses that leave the listener waiting for the verb, brackets, long names said twice in a row.",
      "Vary sentence length: a run of short ones, then one that rolls. End a beat on a short sentence and put the strongest word last in its sentence.",
      "Give the reader moments to perform: a voice to do, a sound to make, a pause before the page turns. Put speech before the tag (\"Wait!\" said Mo), and keep tags plain.",
      "Repetition with a small change each time is a gift to the reader; keep and sharpen it. Change how lines sound, never what happens.",
    ].join("\n"),
  },
  {
    id: "simpler",
    match: W("simpler|easier|plainer|simple words|easy words|einfacher\\w*|leichter\\w*|verständlicher"),
    brief: [
      "Simple is not flat. Swap long and abstract words for short, concrete ones a child of this age knows, but keep one or two delicious words the picture or the sentence explains (\"rich, not hard\").",
      "One idea per sentence. Split long sentences at \"and\", \"because\" and \"which\". Put who and what they do at the front.",
      "Replace named feelings and summaries with what the child sees and does. Never add explanations, never talk down.",
      "Keep the sound play, the repetition, the names and every event.",
    ].join("\n"),
  },
  {
    id: "shorter",
    match: W("shorter|shorten|cut|trim|tighter|kürzer|kürzen|straffer|knapper"),
    brief: [
      "Cut whole sentences and beats before you cut words from every line. First go: description the picture will show (colors, the room, what someone wears), lines that repeat what the reader already knows, and every \"suddenly\", \"very\" and \"then\".",
      "Never compress into summary (\"after a long day of adventures\"). Keep the hero's own actions, the dialogue that carries character, the refrain, the turn, the last page and every name.",
      "Keep the shape: the tries that build to the turn stay in order; a three-try pattern may become two, never one.",
    ].join("\n"),
  },
  {
    id: "longer",
    match: W("longer|lengthen|expand|more story|länger|ausführlicher|erweitern"),
    brief: [
      "Add story, never words: one more try before the turn, a short exchange of dialogue, a small scene that shows who the hero is, a line that returns.",
      "Every new sentence must earn its place by moving the story or the feeling. No extra adjectives, no recaps, no explanations. Keep the ending as it is unless asked.",
    ].join("\n"),
  },
  {
    id: "warmerEnding",
    match: W("warm\\w*|happier|softer ending|cozier|herzlich\\w*|wärmer\\w*|fröhlicher\\w*|glücklicher\\w*|schöneres ende"),
    brief: [
      "Warmth is shown, not said: avoid the words love, happy, best day and the like. Close on one small physical image (a hand found in the dark, a shared blanket, the dog's chin on a knee).",
      "Echo the opening or the refrain with a small change, and let the hero's want be met in a way they made happen.",
      "No lesson, no \"and they lived happily ever after\". The last lines get shorter. Change the last beat or two only.",
    ].join("\n"),
  },
  {
    id: "funnier",
    match: W("funn\\w*|sillier|silly|humou?r\\w*|jokes?|lustig\\w*|witzig\\w*|komisch\\w*|albern\\w*"),
    brief: [
      "Children laugh at surprise, at things that grow in threes, at a character who is confidently wrong, and at the gap between what the words say and what the picture will show.",
      "Use precise, silly specifics (a sock, a single pea, Grandpa's left slipper), sound words, physical comedy. Set up, pause on a beat break, keep the payoff short.",
      "Never mock the child, no grown-up irony or sarcasm. The warmth stays.",
    ].join("\n"),
  },
  {
    id: "calmer",
    match: W("calm\\w*|quieter|gentler|bedtime|sleepy|ruhig\\w*|sanft\\w*|leiser\\w*|einschlaf\\w*|gute[- ]nacht"),
    brief: [
      "Lower the volume as the book goes on: stakes, speed and sound all settle. In the second half the sentences slow, with soft sounds (m, l, s, long vowels) and gentle repetition that lulls.",
      "No loud noises, chases or cliff-hangers late in the book. Light dims, the world goes still, and the final lines are short and slow.",
      "Keep the story's events; change their pace and texture.",
    ].join("\n"),
  },
  {
    id: "lessScary",
    match: W("less scary|not (?:so|as|too) scary|less frightening|weniger gruselig|nicht so gruselig|weniger unheimlich|weniger angst\\w*"),
    brief: [
      "Keep the tension, shrink the threat: make the danger smaller, known or a bit silly, give the hero a companion or a tool, and resolve it sooner.",
      "Replace dark, alone and lost with dusk, together and not-yet-found. No harm to anyone, no lingering dread on the page before bed.",
    ].join("\n"),
  },
  {
    id: "vivid",
    match: W("vivid\\w*|livelier|colou?rful|more detail\\w*|lebendig\\w*|anschaulich\\w*|bildhaft\\w*|farbig\\w*"),
    brief: [
      "One surprising, exact detail beats three adjectives. Strong verbs instead of adverbs, specific nouns instead of general ones (a red rain boot, not shoes).",
      "Reach past sight: a sound, a smell, how something feels in the hand. Show feelings through the body and what the hero does.",
      "At most one fresh comparison, drawn from a child's world. Keep the length about the same.",
    ].join("\n"),
  },
  {
    id: "nicer",
    match: W("nicer|better|prettier|more beautiful|schöner|besser"),
    brief: [
      "Polish, do not replace: find the freshest verb, the most exact noun, the best sound and the strongest last word for each line.",
      "Cut what is stock or vague, keep what is specific and true to the story's voice. Keep the meaning, the names and roughly the length.",
    ].join("\n"),
  },
];

/** Most briefs one request gets: a second one covers "shorter and simpler"; more crowds out the request. */
const MAX_CRAFTS = 2;

/** The briefs a request asks for, most specific first. */
export function editCraftsFor(instruction: string): EditCraft[] {
  const text = instruction.trim();
  if (!text) return [];
  const found = EDIT_CRAFTS.filter((craft) => craft.match.test(text));
  // "Nicer" is the catch-all: it stands only when nothing more specific matched.
  const specific = found.filter((craft) => craft.id !== "nicer");
  return (specific.length > 0 ? specific : found).slice(0, MAX_CRAFTS);
}

/**
 * The briefs as the prompt reads them; "" when the request matched none. A
 * request for rhyme also gets how rhyme works in the book's language.
 */
export function editCraftBlock(instruction: string, locale?: string | null): string {
  return editCraftsFor(instruction)
    .map((craft) => {
      if (craft.id !== "rhyme") return craft.brief;
      const pack = languagePack(locale);
      return `${craft.brief}\nRhyme in ${pack.englishName}: ${pack.verse.rules}`;
    })
    .join("\n\n");
}
