import assert from "node:assert/strict";
import { describesOtherKind } from "../books-frontend/src/core/book/anchorBeing";
import { describesSomeoneElse } from "../books-frontend/src/core/book/anchorDescription";
import {
  dropLowImportance,
  foldWornItemsIntoOwners,
  refineAnalyzedAnchors,
  sameSubject,
} from "../books-frontend/src/core/book/anchorMerge";
import {
  mergeAliasNames,
  normalizeAnchorName,
  reconcileAnchorIds,
} from "../books-frontend/src/core/book/anchorRefs";
import { matchAnchorNames } from "../books-frontend/src/core/pipeline/screenplay";
import { finishAnalysis, readsFactsWithDraft } from "../books-frontend/src/core/pipeline/analysis";
import { generateStoryDraft } from "../books-frontend/src/core/pipeline/storyDraft";
import { significantUnlisted, withNewSubjectsOnPages } from "../books-frontend/src/core/guide/unlistedRead";
import { subjectsMayHaveChanged } from "../books-frontend/src/core/guide/storyChange";
import { openaiTextProvider } from "../books-frontend/src/core/providers/openai";
import { createDefaultStoryBrief } from "../books-frontend/src/core/story/brief";
import { createDefaultConfig, type BookConfig, type ScreenplayDoc, type StoryBrief } from "../books-frontend/src/core/types";
import { createDefaultPromptsConfig } from "../books-frontend/src/core/prompts/registry";
import { renderTextPrompt } from "../books-frontend/src/core/prompts/render";
import type { Anchor, AnchorImportance, AnchorType, BodyPlan } from "../books-frontend/src/core/types";

function anchor(partial: {
  id?: string;
  name: string;
  type: AnchorType;
  description: string;
  importance?: AnchorImportance;
  aliasNames?: string[];
  bodyPlan?: BodyPlan;
}): Anchor {
  return {
    id: partial.id ?? partial.name.toLowerCase().replace(/\s+/g, "-"),
    name: partial.name,
    source: "analysis",
    type: partial.type,
    description: partial.description,
    importance: partial.importance ?? "high",
    mode: "creative",
    include: true,
    ...(partial.aliasNames ? { aliasNames: partial.aliasNames } : {}),
    ...(partial.bodyPlan ? { bodyPlan: partial.bodyPlan } : {}),
  };
}

const overExtracted: Anchor[] = [
  anchor({
    name: "Mila",
    type: "character",
    bodyPlan: "bipedal",
    description: "A young girl in a bright play outfit and bright yellow boots.",
  }),
  anchor({
    name: "Pip",
    type: "character",
    bodyPlan: "quadruped",
    description: "A small brown puppy with a wiggly tail.",
  }),
  anchor({
    name: "Bluey",
    type: "character",
    bodyPlan: "bipedal",
    description: "A small blue stuffed elephant who giggles and sits up straight.",
  }),
  anchor({
    name: "blue toy elephant",
    type: "object",
    importance: "medium",
    description: "A blue plush elephant that rides in the wagon.",
  }),
  anchor({
    name: "yellow boots",
    type: "object",
    importance: "medium",
    description: "Bright yellow rain boots.",
  }),
  anchor({
    name: "red wagon",
    type: "object",
    importance: "medium",
    description: "A small red wagon with black wheels.",
  }),
  anchor({
    name: "red blanket",
    type: "object",
    importance: "low",
    description: "A soft red picnic blanket.",
  }),
  anchor({
    name: "strawberries",
    type: "object",
    importance: "low",
    description: "A handful of red strawberries.",
  }),
  anchor({
    name: "mud patch",
    type: "place",
    importance: "low",
    description: "A wet patch of mud in the yard.",
  }),
  anchor({
    name: "green grass",
    type: "place",
    importance: "low",
    description: "Tall tickly green grass.",
  }),
  anchor({
    name: "oak tree",
    type: "place",
    importance: "low",
    description: "A giant oak tree with a pile of dry leaves.",
  }),
];

const refined = refineAnalyzedAnchors(overExtracted);
const names = refined.map((row) => normalizeAnchorName(row.name)).sort();

assert.deepEqual(names, ["bluey", "mila", "pip", "red wagon"]);

const bluey = refined.find((row) => normalizeAnchorName(row.name) === "bluey");
assert.equal(bluey?.type, "character");
assert.match(bluey?.description ?? "", /elephant/i);
assert.ok(
  (bluey?.aliasNames ?? []).some((alias) => normalizeAnchorName(alias).includes("elephant")),
  "Bluey should keep the toy-elephant phrase as an alias",
);
assert.equal(
  refined.filter((row) => /elephant|bluey/i.test(row.name)).length,
  1,
);

const mila = refined.find((row) => normalizeAnchorName(row.name) === "mila");
assert.match(mila?.description ?? "", /boot/i);
assert.equal(
  refined.some((row) => normalizeAnchorName(row.name).includes("boot")),
  false,
);

assert.equal(
  sameSubject(
    anchor({
      name: "Bluey",
      type: "character",
      description: "A small blue stuffed elephant who giggles.",
    }),
    anchor({
      name: "blue toy elephant",
      type: "object",
      description: "A blue plush elephant.",
    }),
  ),
  true,
);

assert.equal(
  sameSubject(
    anchor({
      name: "Bluey the blue toy elephant",
      type: "character",
      description: "A standing toy elephant.",
    }),
    anchor({
      name: "toy elephant",
      type: "object",
      description: "A blue toy.",
    }),
  ),
  true,
);

assert.equal(
  sameSubject(
    anchor({
      name: "Bluey",
      type: "character",
      description: "A small blue stuffed elephant who rides in a wagon.",
    }),
    anchor({
      name: "red wagon",
      type: "object",
      description: "A small red wagon.",
    }),
  ),
  false,
);

assert.equal(
  sameSubject(
    anchor({
      name: "Pip",
      type: "character",
      bodyPlan: "quadruped",
      description: "A small brown puppy.",
    }),
    anchor({
      name: "blue toy elephant",
      type: "object",
      description: "A blue plush elephant.",
    }),
  ),
  false,
);

// "Grandma Rose's cat" names Grandma Rose only as the owner: the cat is not her.
const grandmaAndCat = refineAnalyzedAnchors([
  anchor({
    name: "Grandma Rose",
    type: "character",
    importance: "high",
    description: "An elderly woman with curly silver-gray hair and a lavender cardigan.",
  }),
  anchor({
    name: "Cat",
    type: "character",
    importance: "high",
    bodyPlan: "quadruped",
    aliasNames: ["Grandma Rose's cat", "happy Cat"],
    description: "A fluffy orange tabby cat.",
  }),
]);
assert.deepEqual(
  grandmaAndCat.map((row) => row.name).sort(),
  ["Cat", "Grandma Rose"],
);
assert.match(grandmaAndCat.find((row) => row.name === "Cat")!.description, /tabby cat/);
// Possessives, places and mentions are relationships, not identity.
const rose = anchor({ name: "Grandma Rose", type: "character", description: "An elderly woman." });
const mia = anchor({ name: "Mia", type: "character", description: "A girl." });
assert.equal(sameSubject(rose, anchor({ name: "the cat", type: "character", description: "A cat.", aliasNames: ["Grandma Rose's cat"] })), false);
assert.equal(sameSubject(mia, anchor({ name: "the dog", type: "character", description: "A puppy who follows Mia everywhere." })), false);
assert.equal(sameSubject(rose, anchor({ name: "Grandma Rose's house", type: "place", description: "A cottage." })), false);
assert.equal(sameSubject(mia, anchor({ name: "Mia's teddy", type: "object", description: "A brown teddy bear." })), false);
assert.equal(sameSubject(anchor({ name: "Mom", type: "character", description: "A woman." }), anchor({ name: "Mia's mom", type: "character", description: "A kind woman." })), true);
assert.equal(sameSubject(anchor({ name: "O'Brien", type: "character", description: "x" }), anchor({ name: "Mr O'Brien", type: "character", description: "y" })), true);

// A description of another kind of being than the cast says.
const cat = { kind: "animal" as const, species: "cat" };
assert.equal(describesOtherKind(cat, "An elderly human woman with curly hair."), true);
assert.equal(describesOtherKind(cat, "A fluffy orange tabby cat."), false);
assert.equal(describesOtherKind(cat, "A cat dressed as a pirate, with a hat."), false);
assert.equal(describesOtherKind({ kind: "toy", species: "doll" }, "A princess doll in a pink dress."), false);
assert.equal(describesOtherKind({ kind: "person" }, "A small green frog."), true);
assert.equal(describesOtherKind({ kind: "person" }, "A girl who loves her dog."), false);
// Older books have no kind: an upright teddy kept as a "person" keeps its words.
assert.equal(describesOtherKind({}, "A brown teddy bear."), false);

// A row its own words call an animal, describing a person, carries someone else's look.
const [catRow] = refineAnalyzedAnchors([
  {
    ...anchor({
      name: "Cat",
      type: "character",
      aliasNames: ["Grandma Rose's cat"],
      bodyPlan: "bipedal",
      description: "An elderly human woman with curly silver-gray hair.",
    }),
    heightCm: 160,
    ageYears: 70,
    ageSource: "author",
  },
]);
assert.equal(catRow!.description, "A cat.");
assert.equal(catRow!.bodyPlan, "quadruped");
assert.equal(catRow!.heightCm, undefined);
assert.equal(catRow!.ageYears, undefined);
// A girl called Kitty is a girl.
const [kitty] = refineAnalyzedAnchors([
  anchor({ name: "Kitty", type: "character", aliasNames: ["little Kitty"], description: "A girl with red pigtails." }),
]);
assert.equal(kitty!.description, "A girl with red pigtails.");
// A person whose label names an animal in a person's phrase stays a person.
const [catLady] = refineAnalyzedAnchors([
  anchor({ name: "the cat lady", type: "character", description: "An old woman with many cats." }),
]);
assert.equal(catLady!.description, "An old woman with many cats.");

// A name the other row really carries still merges.
assert.equal(
  sameSubject(
    anchor({ name: "Bluey", type: "character", description: "A toy elephant." }),
    anchor({ name: "Bluey the blue toy elephant", type: "character", description: "A standing toy." }),
  ),
  true,
);

const pipMerged = refineAnalyzedAnchors([
  anchor({ name: "Pip", type: "character", description: "A wiggly puppy." }),
  anchor({
    name: "Pip the puppy",
    type: "character",
    description: "A small brown puppy with a wagging tail.",
  }),
]);
assert.equal(pipMerged.length, 1);
assert.equal(normalizeAnchorName(pipMerged[0]!.name), "pip");

const folded = foldWornItemsIntoOwners([
  anchor({
    name: "Mila",
    type: "character",
    bodyPlan: "bipedal",
    description: "A young girl in a play dress.",
  }),
  anchor({
    name: "Pip",
    type: "character",
    bodyPlan: "quadruped",
    description: "A brown puppy.",
  }),
  anchor({
    name: "yellow boots",
    type: "object",
    description: "Bright yellow rain boots.",
  }),
]);
assert.equal(folded.some((row) => normalizeAnchorName(row.name).includes("boot")), false);
assert.match(
  folded.find((row) => normalizeAnchorName(row.name) === "mila")?.description ?? "",
  /boot/i,
);

assert.deepEqual(
  dropLowImportance(overExtracted)
    .filter((row) => row.type === "place")
    .map((row) => row.name),
  [],
);

const { system } = renderTextPrompt(createDefaultPromptsConfig(), "storyAnalysis", {
  vars: {
    age: "2 years",
    ageGuidance: "",
    languageName: "English",
    story: "Mila pulls on her boots.",
    castHints: "",
    artLooks: "",
    artworkNames: "",
  },
  flags: { hasCastHints: false, hasArtLooks: false, hasArtworkNames: false },
});
assert.match(system, /ONE IDENTITY PER SUBJECT/);
assert.match(system, /THE ROW IS THAT PERSON/);
assert.match(system, /Do not extract clothing/);
assert.equal(
  describesSomeoneElse(
    "Arthur",
    "A young human girl, Arthur's twin sister, with bright eyes and a colorful dress.",
  ),
  true,
);
assert.equal(describesSomeoneElse("Amanda", "Arthur's twin sister, with a ponytail."), false);
assert.equal(describesSomeoneElse("Arthur", "The twin sister of Arthur, in a dress."), true);
const swapped = refineAnalyzedAnchors([
  anchor({
    name: "Arthur",
    type: "character",
    description: "A young human girl, Arthur's twin sister, in a dress.",
  }),
  anchor({ name: "Amanda", type: "character", description: "A girl with a ponytail." }),
]);
assert.equal(swapped.find((row) => row.name === "Arthur")?.description, "");
assert.match(swapped.find((row) => row.name === "Amanda")?.description ?? "", /ponytail/);
assert.doesNotMatch(system, /low = minor but still needs consistency/);

// Twins stay two people, though one description names the other.
const twins = refineAnalyzedAnchors([
  anchor({ name: "Arthur", type: "character", description: "A small boy in a green shirt." }),
  anchor({ name: "Amanda", type: "character", description: "Arthur's twin sister, with a ponytail." }),
]);
assert.deepEqual(twins.map((row) => row.name).sort(), ["Amanda", "Arthur"]);
assert.match(twins.find((row) => row.name === "Arthur")?.description ?? "", /green shirt/);

// Two friends who share a generic label are still two people.
const friends = refineAnalyzedAnchors([
  anchor({ name: "Luca", type: "character", description: "A boy next door.", aliasNames: ["friend", "the neighbour friend"] }),
  anchor({ name: "Nile", type: "character", description: "A girl next door.", aliasNames: ["friend", "the neighbour friend"] }),
]);
assert.deepEqual(friends.map((row) => row.name).sort(), ["Luca", "Nile"]);

const previous = [
  anchor({
    id: "keep-bluey",
    name: "Ellie",
    type: "character",
    description: "Renamed by the author.",
    aliasNames: ["Bluey"],
  }),
];
previous[0]!.source = "user";
const next = [
  anchor({
    id: "fresh",
    name: "Bluey",
    type: "character",
    description: "A blue stuffed elephant.",
    aliasNames: ["the blue toy elephant"],
  }),
];
const reconciled = reconcileAnchorIds(next, previous);
assert.equal(reconciled[0]?.id, "keep-bluey");
assert.equal(reconciled[0]?.name, "Ellie");
assert.deepEqual(
  (reconciled[0]?.aliasNames ?? []).map((alias) => normalizeAnchorName(alias)).sort(),
  ["blue toy elephant", "bluey"],
);

const matched = matchAnchorNames(["the toy elephant"], [
  anchor({
    id: "b1",
    name: "Bluey",
    type: "character",
    description: "A blue stuffed elephant.",
    aliasNames: ["the blue toy elephant", "toy elephant"],
  }),
]);
assert.deepEqual(matched.ids, ["b1"]);
assert.deepEqual(matched.unmatched, []);

assert.deepEqual(mergeAliasNames("Bluey", ["Bluey"], ["the blue toy elephant"], [" toy elephant "]), [
  "the blue toy elephant",
  "toy elephant",
]);

// --- A drafted story comes back read ------------------------------------------
{
  const brief: StoryBrief = {
    ...createDefaultStoryBrief("guided"),
    cast: [{ id: "cast-1", name: "Hugo", kind: "person", age: 5 }] as never,
  };
  const config: BookConfig = {
    ...createDefaultConfig("en-US"),
    textModel: { provider: "openai", id: "test-model" },
    storyBrief: brief,
  };

  // A cast member with drawings is read on its own, after the drawings are looked at.
  assert.equal(readsFactsWithDraft(config), true);
  const drawn: BookConfig = {
    ...config,
    storyBrief: { ...brief, cast: [{ id: "cast-1", name: "Hugo", kind: "person", sourceArt: [{ blobId: "b" }] }] as never },
  };
  assert.equal(readsFactsWithDraft(drawn), false);

  // The reading's answer is held to the author's facts like the separate reading's.
  const read = finishAnalysis(
    {
      summary: "A boy and his kite on a windy hill.",
      anchors: [
        { name: "Hugo", type: "character", description: "A human boy with curly hair.", importance: "high", ageYears: 9, ageBasis: "inferred" },
        { name: "Windy Hill", type: "place", description: "A grassy hill. Layout: a lone oak on the left.", importance: "medium" },
      ],
      embeddings: [],
    },
    { config },
  );
  const hugo = read.anchors.find((a) => a.name === "Hugo");
  assert.equal(hugo?.ageYears, 5, "The author's stated age wins over the model's guess.");
  assert.equal(hugo?.ageSource, "author");
  assert.equal(hugo?.castId, "cast-1");
  assert.ok(read.anchors.some((a) => a.name === "Windy Hill" && a.type === "place"));

  // A part of a place is folded into the place; it never gets a sheet of its own.
  const hallway = finishAnalysis(
    {
      summary: "A girl and the squeaky floorboard in the hallway.",
      anchors: [
        { name: "The Hallway", type: "place", description: "A cozy hallway with pale walls. Layout: from the main view, left to right: a bedroom door, the long floor.", importance: "medium" },
        { name: "The Squeaky Board", type: "object", description: "A long wooden floorboard with a star sticker.", importance: "high", partOfPlace: "the hallway", aliasNames: ["the squeaky spot"] },
        { name: "New Slippers", type: "object", description: "Fuzzy lavender slippers with thick soles.", importance: "high", changesInStory: true },
        { name: "Hugo", type: "character", description: "A human boy with curly hair.", importance: "high" },
      ],
      embeddings: [{ container: "The Hallway", subject: "The Squeaky Board" }],
    },
    { config },
  );
  assert.ok(!hallway.anchors.some((a) => a.name === "The Squeaky Board"), "A floorboard is drawn on a sheet of its own.");
  const hall = hallway.anchors.find((a) => a.name === "The Hallway");
  assert.match(hall?.description ?? "", /The Squeaky Board \(also called the squeaky spot\) is a fixed part of this place.*Layout:/s, "The place doesn't keep its part, before its layout.");
  assert.equal(hallway.embeddings.length, 0, "A folded part is still embedded.");
  assert.ok(hallway.anchors.some((a) => a.name === "New Slippers" && a.type === "object"), "Slippers the story gives are folded into a look.");
  assert.doesNotMatch(hallway.anchors.find((a) => a.name === "Hugo")?.description ?? "", /slippers/i);

  // The backup: a built-in part the reading did not flag is still folded, by the words it is described in.
  const unflagged = (anchors: Parameters<typeof finishAnalysis>[0]["anchors"]) =>
    finishAnalysis({ summary: "A story at home.", anchors, embeddings: [] }, { config }).anchors
      .filter((a) => a.type !== "character")
      .map((a) => a.name);
  const hallway2 = { name: "The Hallway", type: "place" as const, description: "A cozy hallway with a red front door. Layout: the door, the long floor.", importance: "medium" as const };
  assert.deepEqual(
    unflagged([hallway2, { name: "The Star Board", type: "object", description: "A long, narrow wooden floorboard with a star sticker.", importance: "high" }]),
    ["The Hallway"],
    "An unflagged floorboard keeps its own sheet.",
  );
  assert.ok(
    unflagged([hallway2, { name: "Grandpa's Lamp", type: "object", description: "A tall brass floor lamp with a green shade.", importance: "high" }]).includes("Grandpa's Lamp"),
    "A floor lamp is taken for a part of the floor.",
  );
  assert.ok(
    unflagged([hallway2, { name: "The Creaky Step", type: "object", description: "A wooden stair tread.", importance: "high", changesInStory: true }]).includes("The Creaky Step"),
    "A thing the story changes is folded into a place.",
  );
  const garden = { name: "The Garden", type: "place" as const, description: "A green garden with a gate. Layout: the gate, the pond.", importance: "medium" as const };
  assert.deepEqual(
    unflagged([hallway2, garden, { name: "The Red Front Door", type: "object", description: "A red door with a brass knocker.", importance: "high" }]),
    ["The Hallway", "The Garden"],
    "A built-in part does not go to the one place whose description names it.",
  );
  assert.ok(
    unflagged([hallway2, garden, { name: "The Window", type: "object", description: "A round window.", importance: "high" }]).includes("The Window"),
    "A built-in part with no clear place is given to a room anyway.",
  );

  // The draft is read on the reading's own model, beside the polish; the writer only writes.
  const provider = openaiTextProvider as unknown as {
    generateStructured: (creds: unknown, req: { model: string; schemaName?: string; schema: { shape: Record<string, unknown> } }) => Promise<unknown>;
  };
  const original = provider.generateStructured;
  const asked: { name: string; model: string; fields: string[] }[] = [];
  const story = "Hugo ran up Windy Hill with his red kite.\n\nThe wind tugged and tugged.\n\nHugo laughed all the way home.";
  provider.generateStructured = async (_creds, req) => {
    asked.push({ name: req.schemaName ?? "", model: req.model, fields: Object.keys(req.schema.shape) });
    if (req.schemaName === "story_analysis") {
      return {
        summary: "A boy flies a kite.",
        anchors: [{ name: "Hugo", type: "character", description: "A human boy.", importance: "high", ageYears: 9, ageBasis: "inferred" }],
        embeddings: [],
      };
    }
    return { title: "Hugo and the Kite", story, subtitles: ["A windy day"] };
  };
  const reader = { provider: "openai" as const, model: "reader-model", creds: { apiKey: "x" } };
  try {
    const plain = await generateStoryDraft({ brief, config, creds: { apiKey: "x" }, model: "test-model", examples: false });
    assert.equal(plain.facts, undefined, "A draft not asked to read itself returns no reading.");
    assert.ok(asked.every((call) => call.name !== "story_analysis"));
    asked.length = 0;
    const withFacts = await generateStoryDraft({ brief, config, creds: { apiKey: "x" }, model: "test-model", examples: false, readFacts: { step: reader } });
    const writer = asked.find((call) => call.name === "story_draft");
    assert.ok(writer && !writer.fields.includes("anchors"), "The writer was asked for the reading too.");
    const reading = asked.find((call) => call.name === "story_analysis");
    assert.equal(reading?.model, "reader-model", "The draft was not read on the reading's own model.");
    assert.equal(withFacts.facts?.model, "reader-model");
    const read = withFacts.facts?.anchors.find((a) => a.name === "Hugo");
    // The finished reading: the author's facts already hold in it.
    assert.equal(read?.ageYears, 5, "The draft's reading did not keep the author's stated age.");
    assert.equal(read?.castId, "cast-1");
    // A reading that fails leaves the draft as it is, to be read on its own later.
    provider.generateStructured = async (_creds, req) => {
      if (req.schemaName === "story_analysis") throw new Error("reader down");
      return { title: "Hugo and the Kite", story, subtitles: [] };
    };
    const unread = await generateStoryDraft({ brief, config, creds: { apiKey: "x" }, model: "test-model", examples: false, readFacts: { step: reader } });
    assert.equal(unread.story, story);
    assert.equal(unread.facts, undefined);
  } finally {
    provider.generateStructured = original;
  }
}

// --- The page plan's unlisted things ------------------------------------------
{
  const spread = (id: string, illustration: string, anchorIds: string[] = ["hugo"]) =>
    ({ id, kind: "single", text: "", illustration, layoutNote: "", anchorIds, anchorNames: anchorIds.map((x) => x) }) as never;
  const doc = {
    notes: "",
    spreads: [
      spread("s1", "Hugo walks past a butterfly towards Blackberry Hill in the distance."),
      spread("s2", "Hugo crawls through the tunnel under the road."),
      spread("s3", "Hugo climbs the slope of Blackberry Hill with his red kite."),
      spread("s4", "On top of blackberry hill, Hugo lets the red kite fly.", ["hugo", "forest"]),
      spread("s5", "Hugo in the forest, his kite caught in a branch.", ["hugo", "forest"]),
    ],
    unlisted: ["the tunnel", "a butterfly", "Blackberry Hill", "the red kite"],
    frontCover: {},
    backCover: {},
  } as unknown as ScreenplayDoc;
  // One picture's tunnel and butterfly are left to their briefs; what several pictures show is read for.
  assert.deepEqual(significantUnlisted(doc), ["Blackberry Hill", "the red kite"]);
  assert.deepEqual(significantUnlisted(undefined), []);

  const hugo = anchor({ id: "hugo", name: "Hugo", type: "character", description: "A boy." });
  const forest = anchor({ id: "forest", name: "the forest", type: "place", description: "Woods." });
  const hill = anchor({ id: "hill", name: "Blackberry Hill", type: "place", description: "A hill." });
  const kite = anchor({ id: "kite", name: "the red kite", type: "object", description: "A red kite." });

  const patched = withNewSubjectsOnPages(doc, [hugo, forest], [hugo, forest, hill, kite]);
  assert.ok(patched, "Places and things a reading adds go onto the plan's pages.");
  const ids = (id: string) => patched!.spreads.find((s) => s.id === id)!.anchorIds;
  assert.deepEqual(ids("s1"), ["hugo", "hill"]);
  assert.deepEqual(ids("s2"), ["hugo"], "A page whose picture does not show them is left as it is.");
  assert.deepEqual(ids("s3"), ["hugo", "hill", "kite"]);
  // A page already set somewhere keeps its place; the thing it shows still joins it.
  assert.deepEqual(ids("s4"), ["hugo", "forest", "kite"]);
  assert.deepEqual(ids("s5"), ["hugo", "forest"], "Only its names find a thing: \"his kite\" is not \"the red kite\".");
  assert.deepEqual(patched!.spreads.find((s) => s.id === "s3")!.anchorNames, ["hugo", "Blackberry Hill", "the red kite"]);

  // A new person, a dropped subject or a subject of another kind plans the pages again.
  const mia = anchor({ id: "mia", name: "Mia", type: "character", description: "A girl." });
  assert.equal(withNewSubjectsOnPages(doc, [hugo, forest], [hugo, forest, mia]), null);
  assert.equal(withNewSubjectsOnPages(doc, [hugo, forest], [hugo, hill]), null);
  assert.equal(withNewSubjectsOnPages(doc, [hugo, forest], [hugo, { ...forest, type: "object" }]), null);
  assert.equal(withNewSubjectsOnPages(doc, [hugo, forest], [hugo, forest]), doc);
}

// --- When an edit is read again -----------------------------------------------
{
  const paras = [
    "Hugo woke up early and ran to the window.",
    "Outside, the wind was blowing hard over the fields.",
    "He grabbed his red kite and his yellow boots.",
    "Together with Mia he climbed Blackberry Hill.",
    "At the top, the kite flew higher than the birds.",
    "They walked home tired and happy as the sun went down.",
  ];
  const story = paras.join("\n\n");
  const swapped = (i: number, text: string) => paras.map((p, j) => (j === i ? text : p)).join("\n\n");
  // A reworded sentence keeps the reading.
  assert.equal(subjectsMayHaveChanged(story, swapped(1, "Outside, a strong wind was howling across the fields.")), false);
  assert.equal(subjectsMayHaveChanged(story, story.replace("happy", "very happy")), false);
  // A new name, a changed number, a scene added or cut, or most of it rewritten is read again.
  assert.equal(subjectsMayHaveChanged(story, swapped(3, "Together with Mia and Oskar he climbed Blackberry Hill.")), true);
  assert.equal(subjectsMayHaveChanged(story, swapped(0, "Hugo woke up at 6 and ran to the window.")), true);
  assert.equal(subjectsMayHaveChanged(story, [...paras, "A dog joined them.", "The dog barked."].join("\n\n")), true);
  assert.equal(subjectsMayHaveChanged(story, paras.slice(0, 4).join("\n\n")), true);
  assert.equal(
    subjectsMayHaveChanged(story, paras.map((p, i) => (i < 3 ? `${p} It was lovely.` : p)).join("\n\n")),
    true,
    "Half the paragraphs touched is a rewrite.",
  );
  assert.equal(subjectsMayHaveChanged("", story), true);
}

// Ages are in the prompts for calibration and pictures; every step that writes
// story text is told not to state them unless they matter to the story.
{
  const templates = createDefaultPromptsConfig().templates;
  for (const key of ["storyDraft/guided", "storyDraft/coWrite", "storyEdit/revise", "storyEdit/rewrite", "storyLineEdit/draft"]) {
    const ages = (templates[key]?.system ?? []).find((b) => b.id === "ages");
    assert.ok(ages && /age/i.test(ages.text) && !ages.condition, `${key} must always carry the no-stated-ages rule.`);
  }
}

console.log("Story analysis invariants passed.");
