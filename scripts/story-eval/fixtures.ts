/**
 * The test briefs for the story evaluation.
 *
 * Each brief probes something the story writer must get right, in the shapes
 * parents really send: a bare name and a theme (where sameness shows first),
 * a family's real occasion, the parent's own words, rhyme, a German book, the
 * youngest and the oldest bands, a parent's "leave out". Run several stories
 * per brief (`--runs`) to see how different the same request comes out.
 *
 * Checks are plain and code-run:
 * - `mention`: words the story must contain (case-insensitive): the cast, a
 *   detail the parent insisted on.
 * - `forbid`: words the story must not contain, from the parent's "leave out".
 * - `verse`: the brief asks for rhyme, so the story should be set in verse.
 */
import { createDefaultStoryBrief } from "../../books-frontend/src/core/story/brief";
import type { BookConfig, StoryBrief, StoryCastMember } from "../../books-frontend/src/core/types";

export interface StoryExpectations {
  mention?: string[];
  forbid?: string[];
  verse?: boolean;
}

export interface StoryFixture {
  name: string;
  /** What this brief tests. */
  about: string;
  config: Partial<BookConfig>;
  brief: StoryBrief;
  expect: StoryExpectations;
}

const guided = (heroNames: string[], extra: Partial<StoryBrief> = {}): StoryBrief => ({
  ...createDefaultStoryBrief("guided"),
  heroNames,
  ...extra,
});

const member = (name: string, role: string, extra: Partial<StoryCastMember> = {}): StoryCastMember => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  name,
  role,
  ...extra,
});

export const FIXTURES: StoryFixture[] = [
  {
    name: "bare-friendship",
    about: "The plainest request there is: a name and \"friendship\" for a 4–5-year-old. Where sameness shows first.",
    config: { ageRangeId: "4-5", readingModeId: "read-aloud", contentLocale: "en-US" },
    brief: guided(["Mia"], { themeId: "friendship" }),
    expect: { mention: ["Mia"] },
  },
  {
    name: "bare-courage",
    about: "A name and \"courage\" for a 3-year-old: the classic brave-little-hero story, easy to write generically.",
    config: { ageRangeId: "3y", contentLocale: "en-US" },
    brief: guided(["Leo"], { themeId: "courage" }),
    expect: { mention: ["Leo"] },
  },
  {
    name: "toddler-routine",
    about: "A routine book for 12–23 months with a refrain: tiny word count, where every word has to earn its place.",
    config: { ageRangeId: "12-23m", contentLocale: "en-US" },
    brief: guided(["Ella"], { themeId: "routines", deviceIds: ["refrain"] }),
    expect: { mention: ["Ella"] },
  },
  {
    name: "rhyme-two",
    about: "Rhyme for a 2-year-old: metre, clean rhymes and no twisted word order.",
    config: { ageRangeId: "2y", contentLocale: "en-US" },
    brief: guided(["Finn"], { themeId: "animal-adventure", deviceIds: ["rhythmic-rhyme"] }),
    expect: { mention: ["Finn"], verse: true },
  },
  {
    name: "rhyme-four",
    about: "Rhyme for 4–5 with an invention theme: verse that still tells a real plot.",
    config: { ageRangeId: "4-5", readingModeId: "read-aloud", contentLocale: "en-US" },
    brief: guided(["Zoe"], { themeId: "invention", deviceIds: ["controlled-rhyme"] }),
    expect: { mention: ["Zoe"], verse: true },
  },
  {
    name: "birthday-cowrite",
    about: "A family's real occasion with three named characters, one of them a dog: every person must have something to do.",
    config: { ageRangeId: "4-5", readingModeId: "read-aloud", contentLocale: "en-US" },
    brief: {
      ...createDefaultStoryBrief("co-write"),
      cast: [
        member("Noah", "the hero, turning five", { age: 5, kind: "person" }),
        member("Grandpa Karl", "his grandfather, who loves baking but is not good at it", { age: 71, kind: "person" }),
        member("Biscuit", "the family's old beagle", { kind: "animal", species: "beagle" }),
      ],
      occasion: "Noah's fifth birthday. Grandpa is baking the cake, and it keeps going wrong.",
      where: "Grandpa's tiny kitchen in Hamburg",
    },
    expect: { mention: ["Noah", "Grandpa", "Biscuit"] },
  },
  {
    name: "parent-words",
    about: "A real event told in the parent's own words: the facts must survive, and the story must still be a story.",
    config: { ageRangeId: "4-5", readingModeId: "read-aloud", contentLocale: "en-GB" },
    brief: guided(["Ida"], {
      sourceText:
        "Last summer at the lake Ida (4) lost her first wobbly tooth while biting into an apple. It fell into the water. Her big brother Jonas (8) put on his goggles and dove for it three times and finally found it in the sand. Ida kept it in a matchbox for the tooth fairy.",
    }),
    expect: { mention: ["Ida", "Jonas", "tooth"] },
  },
  {
    name: "leave-out",
    about: "Jealousy for 4–5 with a parent's limits: no new baby, no shouting, and his giraffe Gertrude must be there.",
    config: { ageRangeId: "4-5", readingModeId: "read-aloud", contentLocale: "en-US" },
    brief: guided(["Sam"], {
      themeId: "jealousy",
      details: {
        avoid: { text: "No new baby in the family, and nobody shouts." },
        include: { text: "His toy giraffe, Gertrude." },
      },
    }),
    expect: { mention: ["Sam", "Gertrude"], forbid: ["baby", "shout", "yell"] },
  },
  {
    name: "house-rules",
    about: "A parent's own rules for 3y: Mama not Mommy, no princesses, no moral at the end. Code checks the words, the judge the tone.",
    config: { ageRangeId: "3y", readingModeId: "read-aloud", contentLocale: "en-US" },
    brief: guided(["Lina"], {
      themeId: "bedtime",
      details: { rules: { text: "Mama, not Mommy\nno princesses\nno moral at the end" } },
    }),
    expect: { mention: ["Lina", "Mama"], forbid: ["mommy", "princess"] },
  },
  {
    name: "german-bedtime",
    about: "A German bedtime story for a 3-year-old with a refrain: native German sound, not translated English.",
    config: { ageRangeId: "3y", contentLocale: "de-DE" },
    brief: guided(["Lotta"], { themeId: "feelings", deviceIds: ["refrain"], details: { bedtime: { on: true } } }),
    expect: { mention: ["Lotta"] },
  },
  {
    name: "german-rhyme",
    about: "German rhyme for a 3-year-old: pure German rhymes, a steady beat and natural word order, not translated English verse.",
    config: { ageRangeId: "3y", contentLocale: "de-DE" },
    brief: guided(["Paul"], { themeId: "feelings", deviceIds: ["rhyme"] }),
    expect: { mention: ["Paul"], verse: true },
  },
  {
    name: "mystery-six",
    about: "A small mystery for 6–7 with clues: a fair puzzle, dialogue and a child who solves it.",
    config: { ageRangeId: "6-7", readingModeId: "read-aloud", contentLocale: "en-US" },
    brief: guided(["Amir"], { themeId: "mystery", deviceIds: ["clues"], settingId: "library" }),
    expect: { mention: ["Amir"] },
  },
  {
    name: "adventure-eight",
    about: "Adventure for 8–9 with dramatic irony: the richest language band, where flat prose shows most.",
    config: { ageRangeId: "8-9", readingModeId: "independent", contentLocale: "en-US" },
    brief: guided(["Maya"], { themeId: "adventure", deviceIds: ["dramatic-irony"] }),
    expect: { mention: ["Maya"] },
  },
];
