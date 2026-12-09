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

console.log("Story analysis invariants passed.");
