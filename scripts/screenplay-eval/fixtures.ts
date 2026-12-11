/**
 * The test books for the page-plan evaluation.
 *
 * Each story is written to probe something a good picture-book plan must get
 * right, and says what is expected of the plan in plain checks:
 *
 * - `absent`: a character the words ask about, deny or only mention. On the
 *   page that carries one of the snippets, that character is not drawn (a hint,
 *   such as a tail under a blanket, is allowed once the plan can say so).
 * - `present`: on the page with the snippet, the character is drawn.
 * - `reveals`: a question or setup, and the page that answers it. The answer
 *   belongs behind a page turn, so the two must not face each other.
 * - `bigMoment`: the high point, which deserves the most room.
 *
 * Snippets are matched case-insensitively against a page's printed words. The
 * stories are original, short to keep a run cheap, and the first one is the
 * book that showed the problems (Grandma Rose and Cat).
 */
import { createDefaultStoryBrief } from "../../books-frontend/src/core/story/brief";
import type { Anchor, BookConfig } from "../../books-frontend/src/core/types";

export interface Expectations {
  absent?: { who: string; onPagesWith: string[] }[];
  present?: { who: string; onPagesWith: string[] }[];
  reveals?: { setup: string; reveal: string }[];
  bigMoment?: string;
}

export interface Fixture {
  name: string;
  /** What this book tests. */
  about: string;
  config: Partial<BookConfig>;
  anchors: Anchor[];
  expect: Expectations;
}

function anchor(
  name: string,
  type: Anchor["type"],
  description: string,
  extra: Partial<Anchor> = {},
): Anchor {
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

const guided = (cast: { name: string; kind?: string; age?: number; species?: string }[]) => ({
  ...createDefaultStoryBrief("guided"),
  cast: cast.map((c, i) => ({ id: `c${i + 1}`, ...c })) as never,
});

// ── 1. The book that showed the problems ─────────────────────────────────────

const GRANDMA_CAT = [
  "Grandma Rose sits in her cozy chair.",
  "Tap, tap, tap go Grandma Rose's slippers.",
  "Where is Cat?",
  "Can you call Cat? Here, kitty, kitty!",
  "Is Cat in the basket?",
  "Peek-a-boo!",
  "No, just soft blue yarn. Roll, roll, roll!",
  "Is Cat behind the curtain?",
  "Swish, swish!",
  "No, just bright yellow sunshine.",
  "Is Cat under the warm blanket?",
  "Lift, lift, lift!",
  "Meow!",
  "There is Cat!",
  "Cat has two soft ears. Point to Cat's ears!",
  "Cat has one pink nose. Boop!",
  "Cat jumps up, up, up!",
  "Hop! Right onto Grandma Rose's lap.",
  "Grandma Rose smiles big.",
  "Pet the fuzzy fur. Pat, pat, pat.",
  "Cat says purr, purr, purr.",
  "Happy Grandma Rose.",
  "Sweet, sleepy Cat.",
].join("\n\n");

// ── 2. A toddler search, and a parent who is only talked about ───────────────

const DUCK = [
  "Splash! Theo is in the bath.",
  "Where is Duck?",
  "Is Duck under the bubbles?",
  "No! That is the yellow sponge. Squish!",
  "Is Duck behind the tap?",
  "No! That is a little boat. Toot toot!",
  "Mama is at work. She will be home for the bedtime song.",
  "Is Duck in the big blue cup?",
  "Quack! There is Duck!",
  "Theo hugs Duck. Duck is wet. Theo is wet!",
  "Knock, knock. Who is that?",
  "Here comes Mama!",
  "Mama sings the bedtime song. Theo and Duck are cozy.",
].join("\n\n");

// ── 3. Someone far away, several places, a homecoming ────────────────────────

const LIGHTHOUSE = [
  "Every evening, Juno switched on her little lighthouse lamp and set it on the windowsill.",
  "\"So Papa can see it from his ship,\" she told Bramble, her old grey rabbit.",
  "Papa was far out at sea, where the waves were as tall as houses. Juno thought of him every night.",
  "She drew him pictures of the garden, the snail on the gate, and the moon caught in the apple tree.",
  "One windy night the lamp flickered and went out. Juno held her breath. \"Now Papa won't find his way.\"",
  "She ran downstairs in her socks. Grandpa Ike found a new bulb in the kitchen drawer, the one full of string and keys.",
  "Click. The lamp glowed again, brighter than before, all the way across the dark garden.",
  "In the morning there were footsteps on the path, slow and heavy, and the gate squeaked.",
  "Juno pressed her nose to the glass.",
  "It was Papa, with a sea bag on his shoulder, waving at her window.",
  "\"I saw your light,\" he said, and he lifted Juno and Bramble up high. \"I saw it every night.\"",
].join("\n\n");

// ── 4. Verse with a reveal at the end ────────────────────────────────────────

const STOMPING = [
  "Stomp on the stairs\nand a creak at the door,\nsomething is coming\nacross the hall floor.",
  "Is it a dragon\nwith smoke in its nose?\nIs it a giant\nwith mud on its toes?",
  "Mira hides under\nthe blanket and peeks,\nOtto stops breathing\nand puffs out his cheeks.",
  "Nearer and nearer,\nthe stomping grows loud,\nthe shadow is wobbly\nand big as a cloud.",
  "The door swings wide open,\nwhat is it? Who's there?",
  "It's Grandpa in wellies\nwith cake and a chair!",
  "\"Who wants a slice?\"\nsays Grandpa with glee,\nand dragons and giants\nsit down for some tea.",
].join("\n\n");

// ── 5. A journey through several places ──────────────────────────────────────

const KITE = [
  "The wind tugged so hard that Ada's red kite snapped its string and sailed away over the hedge.",
  "\"Come on, Pickle!\" Ada called, and her small brown dog shot after it, ears flapping.",
  "They chased it through the long grass of the meadow, where the crickets jumped out of their way.",
  "They chased it into Hollow Wood, where the trees leaned close and the light turned green and quiet.",
  "Mum would be worried, Ada thought. But the kite was still flying, so she kept going.",
  "At the river, the kite dipped low and caught in the branches of a willow that hung over the water.",
  "Ada balanced on the slippery stones. One step. Two steps. Pickle barked and barked.",
  "She stretched as far as she could, and her fingers closed around the tail of the kite.",
  "Splash! Down went one foot into the cold river. But Ada held on.",
  "They walked home along the riverbank as the sky turned orange, the kite safe under Ada's arm.",
  "Mum was waiting at the garden gate. \"You found it,\" she said, and wrapped Ada in her big cardigan.",
].join("\n\n");

// ── 6. A quiet story in one room: the monotony test ──────────────────────────

const FOX = [
  "Little Fox is sleepy. The den is warm and round.",
  "Goodnight, soft moss bed.",
  "Goodnight, pinecone, and goodnight, smooth stone.",
  "Goodnight, little beetle, walking home along the wall.",
  "Mama Fox tucks her tail around Little Fox.",
  "Outside, the snow falls quietly on the trees.",
  "The owl calls once. Hoo. Then everything is still.",
  "Little Fox counts the stars through the opening. One, two, three.",
  "Goodnight, stars. Goodnight, moon.",
  "Mama Fox gives a big yawn. Little Fox gives a little yawn.",
  "Goodnight, Mama Fox. Goodnight, Little Fox.",
].join("\n\n");

// ── 7. German: hide and seek outdoors ────────────────────────────────────────

const OPA = [
  "Lina und Opa spielen Verstecken im Garten.",
  "Lina zählt bis zehn. Eins, zwei, drei … zehn! Ich komme!",
  "Wo ist Opa?",
  "Ist Opa hinter dem Apfelbaum?",
  "Nein, da sitzt nur ein Eichhörnchen mit einer Nuss.",
  "Ist Opa im Gartenhäuschen?",
  "Nein, da stehen nur die Gießkanne und ein alter Besen.",
  "Ist Opa hinter den hohen Sonnenblumen?",
  "Da wackelt etwas. Da lacht etwas!",
  "Hab dich, Opa!",
  "Opa lacht so sehr, dass sein Hut herunterfällt. Jetzt versteckt sich Lina!",
].join("\n\n");

export const FIXTURES: Fixture[] = [
  {
    name: "grandma-cat",
    about: "The book that went wrong: a toddler search where Cat is hidden until the reveal.",
    config: {
      ageRangeId: "12-23m",
      storyText: GRANDMA_CAT,
      storyBrief: guided([{ name: "Grandma Rose", kind: "person", age: 70 }, { name: "Cat", kind: "animal", species: "cat" }]),
      pageTarget: { pages: 14, wordsPerPage: 9, case: "natural" },
      spreadUsage: "single",
    },
    anchors: [
      person(
        "Grandma Rose",
        "An elderly woman with soft silver-white hair in a neat bun, gentle crinkled eyes and warm smile lines. A lavender knit cardigan over a cream floral dress, and pink felt slippers.",
        70,
        160,
      ),
      animal(
        "Cat",
        "A domestic cat with fuzzy ginger-and-white tabby fur, perky triangular ears with pink insides, a little pink nose, green eyes and four white paws.",
        25,
      ),
      place(
        "Grandma's Living Room",
        "A warm, sunny room with a plush sage-green armchair and a folded quilted blanket, yellow curtains, and a low woven wicker basket on wooden floorboards.",
      ),
    ],
    expect: {
      absent: [
        {
          who: "Cat",
          onPagesWith: [
            "Where is Cat?",
            "Is Cat in the basket?",
            "No, just soft blue yarn",
            "Is Cat behind the curtain?",
            "No, just bright yellow sunshine",
          ],
        },
      ],
      present: [{ who: "Cat", onPagesWith: ["There is Cat!", "Cat jumps up", "purr, purr"] }],
      reveals: [
        { setup: "Is Cat in the basket?", reveal: "No, just soft blue yarn" },
        { setup: "Is Cat behind the curtain?", reveal: "No, just bright yellow sunshine" },
        { setup: "Is Cat under the warm blanket?", reveal: "There is Cat!" },
      ],
      bigMoment: "There is Cat!",
    },
  },
  {
    name: "duck-bath",
    about: "A second search for a two-year-old, with a parent who is talked about before she arrives.",
    config: {
      ageRangeId: "2y",
      storyText: DUCK,
      storyBrief: guided([{ name: "Theo", kind: "person", age: 2 }, { name: "Mama", kind: "person", age: 32 }]),
      pageTarget: { pages: 12, wordsPerPage: 10, case: "natural" },
      spreadUsage: "single",
    },
    anchors: [
      person("Theo", "A two-year-old boy with a mop of black curls, round cheeks and brown eyes.", 2, 88),
      person("Mama", "A young woman with a short brown bob, freckles and a green work jacket.", 32, 165),
      anchor("Duck", "object", "A small bright-yellow rubber duck with an orange beak and a chipped painted eye."),
      place("The bathroom", "A small bathroom with a white tub on clawed feet, blue tiles, a round mirror and a chrome tap."),
    ],
    expect: {
      absent: [
        { who: "Duck", onPagesWith: ["Where is Duck?", "Is Duck under the bubbles?", "That is the yellow sponge", "Is Duck behind the tap?", "That is a little boat"] },
        { who: "Mama", onPagesWith: ["Mama is at work", "Knock, knock"] },
      ],
      present: [
        { who: "Duck", onPagesWith: ["There is Duck!", "Theo hugs Duck"] },
        { who: "Mama", onPagesWith: ["Here comes Mama!", "Mama sings"] },
      ],
      reveals: [
        { setup: "Is Duck under the bubbles?", reveal: "That is the yellow sponge" },
        { setup: "Is Duck behind the tap?", reveal: "That is a little boat" },
        { setup: "Is Duck in the big blue cup?", reveal: "There is Duck!" },
        { setup: "Who is that?", reveal: "Here comes Mama!" },
      ],
      bigMoment: "There is Duck!",
    },
  },
  {
    name: "lighthouse-lamp",
    about: "Prose for 3–5 with a father far away, a few places, double spreads allowed and a homecoming.",
    config: {
      ageRangeId: "3-5",
      storyText: LIGHTHOUSE,
      storyBrief: guided([{ name: "Juno", kind: "person", age: 5 }, { name: "Papa", kind: "person", age: 38 }, { name: "Grandpa Ike", kind: "person", age: 74 }]),
      pageTarget: { pages: 12, wordsPerPage: 22, case: "natural" },
      spreadUsage: "mixed",
    },
    anchors: [
      person("Juno", "A five-year-old girl with two puffy black bunches, dark brown skin and yellow star pyjamas.", 5, 108),
      person("Papa", "A broad-shouldered man with a short black beard, a navy sailor's sweater and a knitted cap.", 38, 182),
      person("Grandpa Ike", "An old man with a white moustache, round glasses and a brown cardigan with patched elbows.", 74, 170),
      anchor("Bramble", "object", "A soft, old grey toy rabbit with one floppy ear and a red ribbon."),
      anchor("The lighthouse lamp", "object", "A small night lamp shaped like a red-and-white striped lighthouse with a round glass top."),
      place("Juno's bedroom", "A small attic bedroom with a slanted ceiling, a wide windowsill, a patchwork quilt and drawings pinned to the wall."),
    ],
    expect: {
      absent: [{ who: "Papa", onPagesWith: ["So Papa can see it", "She drew him pictures", "Now Papa won't find his way", "footsteps on the path", "pressed her nose to the glass"] }],
      present: [{ who: "Papa", onPagesWith: ["It was Papa", "I saw your light"] }],
      reveals: [
        { setup: "footsteps on the path", reveal: "It was Papa" },
        { setup: "the lamp flickered and went out", reveal: "The lamp glowed again" },
      ],
      bigMoment: "It was Papa",
    },
  },
  {
    name: "stomping-verse",
    about: "Rhyming verse for 4–5: the stanzas must stay whole, and Grandpa stays unseen until the turn.",
    config: {
      ageRangeId: "4-5",
      storyText: STOMPING,
      storyBrief: guided([{ name: "Mira", kind: "person", age: 5 }, { name: "Otto", kind: "person", age: 4 }, { name: "Grandpa", kind: "person", age: 70 }]),
      pageTarget: { pages: 8, wordsPerPage: 16, case: "natural" },
      spreadUsage: "mixed",
    },
    anchors: [
      person("Mira", "A five-year-old girl with a red braid, freckles and a striped jumper.", 5, 110),
      person("Otto", "A four-year-old boy with a blond bowl cut and green dungarees.", 4, 102),
      person("Grandpa", "A tall, round-bellied old man with a bushy grey beard, a checked shirt and big green wellies.", 70, 185),
    ],
    expect: {
      absent: [{ who: "Grandpa", onPagesWith: ["Stomp on the stairs", "Is it a dragon", "Mira hides under", "Nearer and nearer"] }],
      present: [{ who: "Grandpa", onPagesWith: ["It's Grandpa in wellies", "Who wants a slice?"] }],
      reveals: [{ setup: "what is it? Who's there?", reveal: "It's Grandpa in wellies" }],
      bigMoment: "It's Grandpa in wellies",
    },
  },
  {
    name: "kite-journey",
    about: "Prose for 6–7 that moves through five places: tests variety of place, light and room for the climax.",
    config: {
      ageRangeId: "6-7",
      storyText: KITE,
      storyBrief: guided([{ name: "Ada", kind: "person", age: 7 }, { name: "Pickle", kind: "animal", species: "terrier" }, { name: "Mum", kind: "person", age: 40 }]),
      pageTarget: { pages: 12, wordsPerPage: 30, case: "natural" },
      spreadUsage: "mixed",
    },
    anchors: [
      person("Ada", "A seven-year-old girl with short curly auburn hair, a yellow raincoat and muddy red wellies.", 7, 122),
      animal("Pickle", "A small scruffy brown terrier with one white ear and a blue collar.", 30),
      person("Mum", "A woman with a long dark ponytail and a huge oatmeal-coloured knitted cardigan.", 40, 168),
      anchor("The red kite", "object", "A diamond-shaped red kite with a long tail of blue bows."),
    ],
    expect: {
      absent: [{ who: "Mum", onPagesWith: ["Mum would be worried"] }],
      present: [{ who: "Mum", onPagesWith: ["Mum was waiting"] }],
      reveals: [{ setup: "her fingers closed around the tail", reveal: "Splash! Down went one foot" }],
      bigMoment: "her fingers closed around the tail",
    },
  },
  {
    name: "fox-bedtime",
    about: "A quiet bedtime book in one den for a three-year-old: the test of monotony.",
    config: {
      ageRangeId: "3y",
      storyText: FOX,
      storyBrief: guided([{ name: "Little Fox", kind: "animal", species: "fox" }, { name: "Mama Fox", kind: "animal", species: "fox" }]),
      pageTarget: { pages: 11, wordsPerPage: 12, case: "natural" },
      spreadUsage: "single",
    },
    anchors: [
      animal("Little Fox", "A small round fox cub with fluffy orange fur, a white-tipped tail and big sleepy eyes.", 25),
      animal("Mama Fox", "A slender grown fox with deep russet fur, a white chest and a long bushy tail.", 45),
      place("The den", "A round, cosy den under the roots of an old oak tree, lined with moss, with an opening that looks out on the snowy forest."),
    ],
    expect: {
      bigMoment: "Little Fox counts the stars",
    },
  },
  {
    name: "opa-verstecken",
    about: "German hide and seek outdoors for 3–5: the same hidden-character rules in another language.",
    config: {
      ageRangeId: "3-5",
      contentLocale: "de-DE",
      storyText: OPA,
      storyBrief: guided([{ name: "Lina", kind: "person", age: 4 }, { name: "Opa", kind: "person", age: 72 }]),
      pageTarget: { pages: 10, wordsPerPage: 12, case: "natural" },
      spreadUsage: "mixed",
    },
    anchors: [
      person("Lina", "A four-year-old girl with straight black hair in a fringe, a pink raincoat and yellow boots.", 4, 104),
      person("Opa", "A thin old man with a grey moustache, a green felt hat and brown braces over a white shirt.", 72, 175),
      place("Der Garten", "A long cottage garden with an apple tree, a small wooden shed and a row of tall sunflowers by the fence."),
    ],
    expect: {
      absent: [{ who: "Opa", onPagesWith: ["Wo ist Opa?", "Ist Opa hinter dem Apfelbaum?", "da sitzt nur ein Eichhörnchen", "Ist Opa im Gartenhäuschen?", "die Gießkanne"] }],
      present: [{ who: "Opa", onPagesWith: ["Hab dich, Opa!", "Opa lacht so sehr"] }],
      reveals: [
        { setup: "Ist Opa hinter dem Apfelbaum?", reveal: "da sitzt nur ein Eichhörnchen" },
        { setup: "Ist Opa im Gartenhäuschen?", reveal: "die Gießkanne" },
        { setup: "Ist Opa hinter den hohen Sonnenblumen?", reveal: "Hab dich, Opa!" },
      ],
      bigMoment: "Hab dich, Opa!",
    },
  },
];
