/**
 * The fixed story set of the book evaluation.
 *
 * Twelve stories across the age bands, each made into a whole book (character
 * and place sheets, page plan, covers, pictures, layout) and photographed. The
 * seven stories of the page-plan evaluation are reused as they are, so both
 * evaluations read the same words and the same cast; five are new.
 *
 * The set is fixed: changing a story's words or cast resets every comparison
 * against earlier runs, so it is done only with a note in `history.jsonl`.
 *
 * Each story names today's layout it is laid out in, spread so all four are
 * covered, and the overlay layout (words over the picture) where legibility is
 * the question. Art styles live in the admin catalogue, not in code, so a story
 * names one only where the story needs it; the others take a style from the
 * catalogue in turn (see `artStyleFor` in eval.ts), so a run covers several.
 */
import { createDefaultStoryBrief } from "../../books-frontend/src/core/story/brief";
import type { Anchor, BookConfig } from "../../books-frontend/src/core/types";
import type { BookLanguageId } from "../../books-frontend/src/core/config/bookLanguages";
import { FIXTURES, type Expectations, type Fixture } from "../screenplay-eval/fixtures";

/** Today's four fixed layouts (`core/book/layouts.ts`). */
export type LayoutId = "outer-text" | "overlay-bottom" | "split-side" | "split-stack";

export interface BookStory extends Fixture {
  /** Today's layout the book is set in. */
  layoutId: LayoutId;
  /** An art style id from the admin catalogue, or null to take the next in turn. */
  artStyleId: string | null;
  /** Further book languages beside the lead (at most two). */
  otherLanguages?: BookLanguageId[];
  /** Whether this story's book is drawn as a wraparound cover. */
  coverWrap?: boolean;
}

// ── Helpers (as in the page-plan fixtures) ───────────────────────────────────

function anchor(name: string, type: Anchor["type"], description: string, extra: Partial<Anchor> = {}): Anchor {
  return {
    id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    name,
    type,
    description,
    importance: "high",
    mode: "creative",
    include: true,
    ...extra,
  };
}
const person = (name: string, description: string, ageYears: number, heightCm: number) =>
  anchor(name, "character", description, { ageYears, heightCm, bodyPlan: "bipedal" });
const animal = (name: string, description: string, heightCm: number, bodyPlan: Anchor["bodyPlan"] = "quadruped") =>
  anchor(name, "character", description, { heightCm, bodyPlan });
const place = (name: string, description: string) => anchor(name, "place", description, { importance: "medium" });
const thing = (name: string, description: string) => anchor(name, "object", description, { importance: "medium" });
const guided = (cast: { name: string; kind?: string; age?: number; species?: string }[]) => ({
  ...createDefaultStoryBrief("guided"),
  cast: cast.map((c, i) => ({ id: `c${i + 1}`, ...c })) as never,
});

function fromPlanFixtures(name: string, extra: Omit<BookStory, keyof Fixture>): BookStory {
  const fixture = FIXTURES.find((f) => f.name === name);
  if (!fixture) throw new Error(`The page-plan fixtures have no story "${name}".`);
  return { ...fixture, ...extra };
}

function story(
  name: string,
  about: string,
  config: Partial<BookConfig>,
  anchors: Anchor[],
  expect: Expectations,
  extra: Omit<BookStory, keyof Fixture>,
): BookStory {
  return { name, about, config, anchors, expect, ...extra };
}

// ── The new stories ──────────────────────────────────────────────────────────

/** The reference failure (`scripts/fixtures/squeak-underfoot.txt`): one recurring floorboard. */
const SQUEAK = [
  "Three-year-old Zoe knew the squeaky spot in the hallway. It was the floorboard beside the star sticker.",
  "Every morning, Zoe gave it a press. “Squeak!” sang the board.",
  "She pressed the board with one foot, then the other. “Squeak, squeak!”",
  "Zoe grinned. She liked to hear the little song before breakfast.",
  "One morning, a new pair of slippers waited by Zoe’s bed. They had fuzzy toes and soft, thick soles.",
  "Zoe slid her feet inside. Swish, swish, she shuffled down the hallway.",
  "The slippers kept her toes snug. Zoe’s toes wriggled under the fuzz.",
  "At the star sticker, she stopped. “Good morning, squeak!” she said, and put out one foot.",
  "She stepped on the star-sticker board. Thump.",
  "Zoe lifted her foot and looked underneath. “Squeak, are you there?”",
  "She stomped once. She stomped twice. Thump, thump.",
  "The star sticker trembled, but the board stayed quiet. Zoe put her hands on her hips.",
  "Zoe bent close to listen. Ffffft. That was just her breath.",
  "“I’ll try a hop,” she said. Hop, hop, THUMP!",
  "Her fuzzy toes bounced, but the board didn’t squeak. Zoe sat down beside it.",
  "“Squeak, are you there?” She tapped the board with one slippered foot.",
  "Tap, tap, thump. Zoe turned her foot sideways and tapped with its fuzzy toe. Still no squeak.",
  "She leaned close to the crack beside the board. “Squeak, are you hiding?” she whispered. Then she gave the board one more tap.",
  "Thump, thump, ffffft! Her slipper brushed a dust bunny right across the floor.",
  "Zoe chased it to the wall. Then she stopped and looked at her soft slipper sole.",
  "The dust bunny clung to the bottom. Zoe picked it off and set it by the wall.",
  "She pressed her thumb into the thick sole. Squish! It sprang back. “Maybe you’re too soft to make it squeak,” she told her slipper.",
  "She tugged and tugged. POP! Off came one slipper, and out came five pink toes.",
  "Zoe pressed her bare foot on the board. “Squeak!”",
  "“There you are!” said Zoe. She pressed again. “Squeak!”",
  "Zoe stood with one foot bare and one foot fuzzy. She stepped on the board, then on the floor beside it.",
  "Squeak, thump. Squeak, thump.",
  "Faster went her feet. Faster went the sound. Squeak, thump, squeak, thump!",
].join("\n\n");

/** The youngest band: one clear subject a page, very large words. */
const BABY = [
  "Moon is up.",
  "Hello, Moon!",
  "Bear is sleepy.",
  "Yawn, Bear.",
  "Here is Bear's blanket. Soft, soft.",
  "Here is the lamp. Click!",
  "Nose to nose. Kiss, kiss.",
  "Night-night, Bear.",
  "Night-night, Moon.",
  "Night-night, Noa.",
].join("\n\n");

/** A busy place with many things: invented props, and words over busy pictures. */
const MARKET = [
  "On Saturday, Sami and Nana went to the market with a long list and a big striped bag.",
  "The market was loud and bright. There were apples piled like hills and fish laid out on ice.",
  "\"First, six red apples,\" said Nana. Sami counted them into the bag. One, two, three, four, five, six.",
  "\"Next, a loaf of bread with seeds on top.\" The baker's stall smelled warm and sweet.",
  "\"And now, the most important thing,\" said Nana. \"A yellow lemon for my tea.\"",
  "But the lemon stall was empty. Only a sign was left, swinging in the wind.",
  "Sami looked under the tables. He looked behind the flower buckets. He looked between the cheese wheels.",
  "Then he saw it. A tiny yellow something, rolling under the honey stall.",
  "Sami crawled in on his knees and closed his hand around it. A lemon! The very last one.",
  "\"Well spotted,\" said Nana, and the honey man gave Sami a spoonful to taste.",
  "They walked home slowly. The bag was heavy, the sun was low, and the lemon sat right on top.",
].join("\n\n");

/** Two languages over the same pictures: twice the words on every page. */
const RAIN = [
  "Ella has new red boots.",
  "She waits by the window. The sky is grey, but it does not rain.",
  "\"Please, cloud,\" says Ella. \"Just a little rain.\"",
  "Plip. A drop on the glass.",
  "Plip, plop. Two drops. Then three.",
  "Ella runs outside. Splash! The first puddle!",
  "A worm says hello from the grass. A snail climbs the gate.",
  "Splash, splash, SPLASH! The biggest puddle of all.",
  "Papa opens the umbrella. \"Time for soup!\"",
  "Ella's boots stand by the door, still dripping.",
].join("\n\n");

/** The oldest band: longer text, many pages with the same characters, bolder cameras. */
const DRAGON = [
  "Nobody at the Old Town Library believed Tomasz when he said there was a dragon living on the top shelf of the history section. Mrs. Okafor, the librarian, only smiled and stamped his books.",
  "But Tomasz had seen the scorch marks on the ladder and the tiny smoke rings drifting out between the encyclopaedias. So on Thursday afternoon, he climbed up to look.",
  "Behind a row of dusty atlases sat a dragon no bigger than a cat, green as moss, with spectacles balanced on its snout. It was reading a book about castles, upside down.",
  "\"You're holding it wrong,\" said Tomasz before he could stop himself. The dragon looked up, startled, and a puff of smoke made him sneeze.",
  "Its name was Bartholomew, and it had come to the library to learn to read, because every story it knew had a dragon in it and none of them ended well for the dragon.",
  "So Tomasz taught him. Every Thursday they sat in the gap behind the atlases with a torch, and Bartholomew traced the letters with one careful claw.",
  "By winter, Bartholomew could read whole chapters. He liked books about the sea best, and books where the villain turned out to be lonely.",
  "Then, one snowy evening, the heating broke. The library grew so cold that Mrs. Okafor's breath made clouds, and the reading group put their mittens back on.",
  "Tomasz looked up at the top shelf. Bartholomew looked down at the shivering readers. Then, very slowly, the dragon climbed down the ladder.",
  "Nobody screamed. Bartholomew curled up beside the radiator and breathed, warm and gentle, until the whole room glowed like a fireplace.",
  "Mrs. Okafor took off her glasses, cleaned them, and put them back on. \"Well,\" she said. \"I suppose you'll need a library card.\"",
  "Now Bartholomew reads by the radiator every Thursday, and when the story gets exciting, little smoke rings float up to the ceiling.",
].join("\n\n");

// ── The set ──────────────────────────────────────────────────────────────────

export const STORIES: BookStory[] = [
  fromPlanFixtures("grandma-cat", { layoutId: "split-stack", artStyleId: null }),
  fromPlanFixtures("duck-bath", { layoutId: "outer-text", artStyleId: null }),
  fromPlanFixtures("lighthouse-lamp", { layoutId: "overlay-bottom", artStyleId: null, coverWrap: true }),
  fromPlanFixtures("stomping-verse", { layoutId: "split-side", artStyleId: null }),
  fromPlanFixtures("kite-journey", { layoutId: "overlay-bottom", artStyleId: null }),
  fromPlanFixtures("fox-bedtime", { layoutId: "split-stack", artStyleId: null }),
  fromPlanFixtures("opa-verstecken", { layoutId: "outer-text", artStyleId: null }),
  story(
    "squeak-underfoot",
    "The reference failure: one floorboard on almost every page, in one hallway. Tests invented props, same framing, and whether the board stays one board.",
    {
      ageRangeId: "3-5",
      storyText: SQUEAK,
      storyBrief: guided([{ name: "Zoe", kind: "person", age: 3 }]),
      pageTarget: { pages: 24, wordsPerPage: 18, case: "natural" },
      spreadUsage: "mixed",
    },
    [
      person("Zoe", "A three-year-old girl with short curly black hair held back by a yellow clip, brown skin and a wide grin. Striped pyjamas in mint and white.", 3, 95),
      thing("The squeaky floorboard", "One honey-coloured pine floorboard in the hallway floor, a little worn in the middle, with a small gold star sticker near one end."),
      thing("Fuzzy slippers", "A pair of new pale-pink slippers with fuzzy toes and thick soft soles."),
      place("The hallway", "A narrow hallway with honey-coloured pine floorboards, white walls, a coat hook by the door and morning light from a window at the far end."),
    ],
    {
      present: [{ who: "Zoe", onPagesWith: ["Every morning, Zoe gave it a press", "POP! Off came one slipper"] }],
      bigMoment: "There you are!",
    },
    { layoutId: "overlay-bottom", artStyleId: null },
  ),
  story(
    "baby-goodnight",
    "The youngest readers: one clear subject per page, very large words always in the same place.",
    {
      ageRangeId: "0-11m",
      storyText: BABY,
      storyBrief: guided([{ name: "Noa", kind: "person", age: 1 }, { name: "Bear", kind: "toy" }]),
      pageTarget: { pages: 10, wordsPerPage: 4, case: "natural" },
      spreadUsage: "single",
    },
    [
      person("Noa", "A one-year-old baby with wispy light-brown hair, chubby cheeks and a cream sleepsuit with little blue moons.", 1, 75),
      anchor("Bear", "object", "A small, well-loved honey-brown teddy bear with a faded red ribbon bow and one ear slightly flatter than the other."),
      place("The nursery", "A calm nursery with a white cot, a round paper lamp, a soft grey rug and a window showing the moon."),
    ],
    { present: [{ who: "Bear", onPagesWith: ["Bear is sleepy", "Night-night, Bear"] }], bigMoment: "Nose to nose" },
    { layoutId: "split-stack", artStyleId: null },
  ),
  story(
    "market-search",
    "A busy market with many things: invented props, words over busy pictures, and a small thing found in a crowd.",
    {
      ageRangeId: "4-5",
      storyText: MARKET,
      storyBrief: guided([{ name: "Sami", kind: "person", age: 5 }, { name: "Nana", kind: "person", age: 68 }]),
      pageTarget: { pages: 12, wordsPerPage: 20, case: "natural" },
      spreadUsage: "mixed",
    },
    [
      person("Sami", "A five-year-old boy with short black hair, warm brown skin, a green hoodie and orange trainers.", 5, 110),
      person("Nana", "A grandmother with grey hair in a bun under a patterned headscarf, round glasses, a long mustard coat and a big red-and-white striped shopping bag.", 68, 158),
      thing("The lemon", "One small, bright-yellow lemon with a green leaf still on its stem."),
      place("The market square", "An open market square of stalls with striped awnings: a fruit stall, a fish stall on ice, a bakery stall, a cheese stall, flower buckets and a honey stall, cobblestones underfoot."),
    ],
    {
      absent: [{ who: "The lemon", onPagesWith: ["But the lemon stall was empty", "Sami looked under the tables"] }],
      present: [{ who: "The lemon", onPagesWith: ["A lemon! The very last one", "the lemon sat right on top"] }],
      reveals: [{ setup: "A tiny yellow something", reveal: "A lemon! The very last one" }],
      bigMoment: "A lemon! The very last one",
    },
    { layoutId: "overlay-bottom", artStyleId: null },
  ),
  story(
    "two-languages",
    "English and German on every page over the same pictures: twice the words to fit and to read over the art.",
    {
      ageRangeId: "4-5",
      storyText: RAIN,
      storyBrief: guided([{ name: "Ella", kind: "person", age: 4 }, { name: "Papa", kind: "person", age: 36 }]),
      pageTarget: { pages: 10, wordsPerPage: 12, case: "natural" },
      spreadUsage: "single",
    },
    [
      person("Ella", "A four-year-old girl with two red-brown pigtails, freckles, a yellow raincoat and shiny new red rubber boots.", 4, 104),
      person("Papa", "A tall man with a short dark beard, a navy knitted jumper and a big green umbrella.", 36, 182),
      place("Ella's garden", "A small garden behind a terraced house with a wooden gate, a patch of lawn, a vegetable bed and a dip in the path where puddles form."),
    ],
    { present: [{ who: "Ella", onPagesWith: ["Splash! The first puddle", "The biggest puddle of all"] }], bigMoment: "The biggest puddle of all" },
    { layoutId: "split-side", artStyleId: null, otherLanguages: ["de-DE"] },
  ),
  story(
    "dragon-library",
    "The oldest band: long text per page, the same small dragon on many pages, bolder cameras and a warm turn at the end.",
    {
      ageRangeId: "8-9",
      storyText: DRAGON,
      storyBrief: guided([{ name: "Tomasz", kind: "person", age: 9 }, { name: "Bartholomew", kind: "creature" }, { name: "Mrs. Okafor", kind: "person", age: 55 }]),
      pageTarget: { pages: 12, wordsPerPage: 45, case: "natural" },
      spreadUsage: "mixed",
    },
    [
      person("Tomasz", "A nine-year-old boy with straight blond hair that falls into his eyes, a blue school jumper with a frayed cuff and a canvas satchel.", 9, 133),
      animal("Bartholomew", "A small dragon the size of a house cat, moss-green scales, a pale belly, little folded wings, round brass spectacles on his snout and a curling tail.", 30),
      person("Mrs. Okafor", "A librarian with short grey natural hair, dark skin, a purple cardigan, a beaded glasses chain and a date stamp in her hand.", 55, 168),
      place("The Old Town Library", "An old library with tall dark-wood shelves, a rolling ladder, a cast-iron radiator under an arched window, a reading corner with mismatched armchairs and a high top shelf of dusty atlases."),
    ],
    {
      absent: [{ who: "Bartholomew", onPagesWith: ["Nobody at the Old Town Library believed Tomasz"] }],
      present: [{ who: "Bartholomew", onPagesWith: ["Behind a row of dusty atlases", "curled up beside the radiator"] }],
      reveals: [{ setup: "So on Thursday afternoon, he climbed up to look", reveal: "Behind a row of dusty atlases" }],
      bigMoment: "curled up beside the radiator",
    },
    { layoutId: "outer-text", artStyleId: null, coverWrap: true },
  ),
];
