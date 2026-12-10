/**
 * Voice cards: the storyteller's voice a book is written in.
 *
 * The same brief written in the same "warm" voice every time is the main
 * reason two generated books sound alike. Real picture-book authors each have
 * a recognisable stance (dry, hushed, cheeky, folk-tale), and a parent who
 * picks one, or the pipeline picking one for them, changes the sound of every
 * line without touching the plot.
 *
 * Each card says how the narrator stands towards the story and the reader, how
 * the sentences move, where the humor or feeling comes from, and what the
 * voice must not do. Age fit stays the band's job: a card never loosens the
 * band's sentence length, vocabulary or safety rules, and it is offered only on
 * the bands it suits (`bands`). The per-band lists in the Story craft catalog
 * are built from here; an admin can edit them per band like themes.
 */
import type { StoryOption } from "../config/storyCraftCatalog";

export interface VoiceCard extends StoryOption {
  /** Age bands this voice is offered on (shipped and retired band ids). */
  bands: readonly string[];
  /** Calm enough for a bedtime story. */
  bedtime: boolean;
}

const BABY = ["0-11m", "12-23m", "0-2"];
const TODDLER = ["2y", "0-2"];
const PRESCHOOL = ["3y", "4-5", "3-5"];
const EARLY = ["6-7", "6-8"];
const OLDER = ["8-9", "10-12", "9-12"];

export const VOICE_CARDS: readonly VoiceCard[] = [
  {
    id: "warm",
    label: "Warm storyteller",
    description: "A loving grown-up telling it close and kind.",
    bands: [...BABY, ...TODDLER, ...PRESCHOOL, ...EARLY, ...OLDER],
    bedtime: true,
    llmGuidance:
      "A warm storyteller sitting next to the child. Affection shows in what the narrator notices (a sock pulled half off, the way the dog sighs), never in adjectives like 'sweet' or 'adorable'. Mostly plain, even sentences with one small surprise of wording per page. Feelings are shown through bodies and actions. No sugar: warmth comes from attention, not from exclamation marks.",
  },
  {
    id: "sound-play",
    label: "Sound and bounce",
    description: "Words that are fun to say out loud: pops, splashes and tongue-ticklers.",
    bands: [...BABY, ...TODDLER, ...PRESCHOOL],
    bedtime: false,
    llmGuidance:
      "A voice made for reading aloud with a bounce. Sounds carry the story: onomatopoeia the child can join in with (splish, thunk, ffffft), alliteration on the key nouns, short words with strong consonants at the end of lines. Vary the beat: two short lines, then a longer one that tumbles. Repeat a sound pattern so the child can anticipate it, then break it once for the joke. Never let sound replace sense: every line still moves the story.",
  },
  {
    id: "hushed",
    label: "Hushed and slow",
    description: "Soft and unhurried, winding down towards sleep.",
    bands: [...BABY, ...TODDLER, ...PRESCHOOL],
    bedtime: true,
    llmGuidance:
      "A hushed voice, as if the room is already dim. Long, soft vowels and m, l, s and sh sounds; few hard consonants. Sentences lengthen and slow as the book goes on, and the last page is the stillest. Things settle one by one (the bird, the boat, the toy, the child). No sudden events after the middle, no exclamation marks, nothing that asks the child to sit up. Calm is earned through small concrete details, not through the word 'calm'.",
  },
  {
    id: "dry-funny",
    label: "Dry and funny",
    description: "A straight-faced narrator who lets the joke land on its own.",
    bands: [...PRESCHOOL, ...EARLY, ...OLDER],
    bedtime: false,
    llmGuidance:
      "Deadpan. The narrator states absurd things in a perfectly calm voice and never explains or laughs at its own jokes. Humor comes from understatement, precise wrong details, a rule of three whose third item swerves, and a gap between what the words say and what is clearly happening. Short sentences for the punchline; the funniest word goes last. No puns for their own sake, no 'silly', 'funny' or 'giggled'. The heart of the story stays real underneath the jokes.",
  },
  {
    id: "cheeky",
    label: "Cheeky narrator",
    description: "A narrator who talks to the reader and plays with the book itself.",
    bands: [...PRESCHOOL, ...EARLY, ...OLDER],
    bedtime: false,
    llmGuidance:
      "A narrator with a personality who speaks straight to the reader: asides in brackets, a warning not to turn the page, a question the reader can answer out loud, an occasional admission that things are not going to plan. Use these sparingly (three or four times in the book) so they stay surprising, and land each one at a page turn. The narrator is on the child's side and never mocks the hero. The story itself still has a real want, obstacle and turn.",
  },
  {
    id: "wonder",
    label: "Quiet wonder",
    description: "Close looking and fresh images: the world made new.",
    bands: [...TODDLER, ...PRESCHOOL, ...EARLY, ...OLDER],
    bedtime: true,
    llmGuidance:
      "A voice of close looking. One fresh, exact image per page, taken from the child's world and seen as if for the first time (rain that 'tapped the window like it wanted to come in'). Concrete nouns and strong verbs; almost no adjectives. Let some moments be quiet and small. The wonder is in precision, never in words like 'magical', 'sparkling' or 'amazing'. Images must be ones a child of this age can picture.",
  },
  {
    id: "folk-tale",
    label: "Old-tale teller",
    description: "The rhythm of a tale told by the fire: threes, patterns and a twist.",
    bands: [...PRESCHOOL, ...EARLY, ...OLDER],
    bedtime: true,
    llmGuidance:
      "The cadence of an oral tale. Patterns of three (three tries, three visitors, three nights), each a little different, the third one turning. A repeated phrase the listener learns. Plain, sturdy sentences that begin with time and place ('In the morning…', 'By the river…'). Characters are drawn in one sharp stroke. No 'once upon a time' and no stated moral: the pattern itself carries the meaning.",
  },
  {
    id: "brisk",
    label: "Fast and daring",
    description: "Pace and suspense: short lines in the action, cliff-hangers at the page turns.",
    bands: [...EARLY, ...OLDER, "4-5"],
    bedtime: false,
    llmGuidance:
      "A voice that moves. In action, short sentences and active verbs; in the pauses before danger, one longer sentence that holds the breath. End pages on a question or a door half open so the page turn pays off. The hero acts and decides, and is sometimes wrong. Tension rises in steps and is released by the hero's own idea, never by luck or a grown-up. Keep peril inside the band's safety rules.",
  },
  {
    id: "close-inner",
    label: "Close to the child",
    description: "Told from inside the hero's head: their logic, worries and odd observations.",
    bands: [...EARLY, ...OLDER],
    bedtime: false,
    llmGuidance:
      "Close third person (or first person if asked), staying inside the hero's head. The narration uses the hero's own logic, private rules, exaggerations and odd noticing ('Dad said ten minutes. Dad's minutes are longer than normal minutes.'). Other characters are seen only through the hero's eyes, so the reader can sometimes see more than the hero does. Emotion comes through what the hero notices and does, not through named feelings.",
  },
];

export function isVoiceCardId(id: unknown): id is string {
  return typeof id === "string" && VOICE_CARDS.some((card) => card.id === id);
}

/** The voices a band offers, as Story craft options. Unknown bands get every card. */
export function voiceOptionsForBand(ageRangeId: string): StoryOption[] {
  const known = VOICE_CARDS.some((card) => card.bands.includes(ageRangeId));
  return VOICE_CARDS.filter((card) => !known || card.bands.includes(ageRangeId)).map(
    ({ id, label, description, llmGuidance }) => ({ id, label, description, llmGuidance }),
  );
}

/**
 * The voice the pipeline picks when the parent has not chosen one: at random
 * among the band's voices, so two books from the same brief do not sound the
 * same. A bedtime story only draws from the calm ones; a book in verse keeps
 * the voices that live with rhyme.
 */
export function pickVoice(
  options: readonly StoryOption[],
  opts: { bedtime?: boolean; verse?: boolean; random?: () => number } = {},
): StoryOption | null {
  const calm = new Set(VOICE_CARDS.filter((card) => card.bedtime).map((card) => card.id));
  const verseFriendly = new Set(["warm", "sound-play", "hushed", "dry-funny", "cheeky", "folk-tale"]);
  let pool = [...options];
  if (opts.bedtime) pool = pool.filter((option) => calm.has(option.id) || !isVoiceCardId(option.id));
  if (opts.verse) pool = pool.filter((option) => verseFriendly.has(option.id) || !isVoiceCardId(option.id));
  if (pool.length === 0) pool = [...options];
  if (pool.length === 0) return null;
  const random = opts.random ?? Math.random;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!;
}
