/**
 * Invariants for the page plan: the words on the pages, who is on them, what
 * the age band allows, and the order of the printed pages.
 *
 * Everything here is arithmetic or a comparison of structure, so it needs no
 * network and no model call. The one model call a plan makes is replaced by a
 * stub that answers with whatever plan a case needs, which is how the repair
 * and the re-cut are exercised: the stub's replies are the "bad" plans.
 */
import assert from "node:assert/strict";
import { fitSpreadsToPages, paginate } from "../books-frontend/src/core/pipeline/pagination";
import {
  generateScreenplay,
  matchAnchorNames,
  keptPages,
  pagePlanInput,
  screenplayPagesSchema,
  screenplaySchema,
} from "../books-frontend/src/core/pipeline/screenplay";
import { toOpenAISchema } from "../books-frontend/src/core/providers/openai/schema";
import { layoutOf, sheetSpecFor } from "../books-frontend/src/core/pipeline/anchorLayout";
import { SET_VIEWS } from "../books-frontend/src/core/types";
import {
  anchorsNamedOnPage,
  completeScreenplayCast,
  inspectScreenplay,
  wordlessAllowance,
} from "../books-frontend/src/core/pipeline/screenplayCheck";
import {
  firstTextMismatch,
  isVerseBlock,
  splitVerseBlocks,
  squash,
  verseBlocks,
} from "../books-frontend/src/core/pipeline/screenplayText";
import {
  atomsOf,
  inspectCuts,
  optimalCuts,
  pagesOfAtoms,
  sanitizeTies,
  sanitizeTurns,
  splitStoryIntoPages,
  structuralTies,
  tiesAcrossTurns,
  type Tie,
} from "../books-frontend/src/core/pipeline/screenplayCuts";
import { inspectScreenplayDensity } from "../books-frontend/src/core/pipeline/screenplayFit";
import { openaiTextProvider } from "../books-frontend/src/core/providers/openai";
import { resolveAudienceOverlays } from "../books-frontend/src/core/prompts/audience";
import { resolveAudienceProfile } from "../books-frontend/src/core/config/audience";
import { createDefaultStoryBrief } from "../books-frontend/src/core/story/brief";
import { storyForPages, readManuscript } from "../books-frontend/src/core/story/manuscriptShape";
import { textFromParagraphs, wordParagraphs } from "../books-frontend/src/core/design";
import { buildIllustrationPrompt, placeLayoutText, withoutSentencesNaming } from "../books-frontend/src/core/pipeline/illustration";
import { planLeadPages } from "../books-frontend/src/core/book/leadPages";
import { sidesNote, swappedPairs } from "../books-frontend/src/core/pipeline/placeSides";
import { createVersionTree } from "../books-frontend/src/core/versioning";
import { artStyleKey } from "../books-frontend/src/core/prompts/style";
import { linkAnchorsToCast } from "../books-frontend/src/core/pipeline/analysis";
import { withCastListing } from "../books-frontend/src/core/book/pageCast";
import { planPageLayout } from "../books-frontend/src/core/book/pageLayout";
import { slotWantsCalmBand } from "../books-frontend/src/core/book/layouts";
import { createDefaultConfig, type Anchor, type BookConfig, type Project, type ScreenplayDoc } from "../books-frontend/src/core/types";

let passed = 0;
function check(condition: unknown, message: string): void {
  assert.ok(condition, message);
  passed += 1;
}

function anchor(name: string, type: Anchor["type"] = "character", extra: Partial<Anchor> = {}): Anchor {
  return {
    id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    name,
    type,
    description: `${name}.`,
    importance: "high",
    mode: "creative",
    include: true,
    ...extra,
  };
}

const MIA = anchor("Mia");
const MOM = anchor("Mia's Mom");
const TEDDY = anchor("Teddy", "object");
const CAST = [MIA, MOM, TEDDY];

// --- Reading the words back -------------------------------------------------------------------------------

{
  const story = "Mia woke up early.\n\nShe looked out of the window. The garden was white with frost.\n\nMia's Mom made cocoa.";
  const pages = ["Mia woke up early.", "She looked out of the window. The garden was white with frost.", "Mia's Mom made cocoa."];
  check(firstTextMismatch(story, pages) === null, "Pages that carry the story are reported as missing words.");
  check(firstTextMismatch(story, ["Mia woke up early.\n\nShe looked   out of the window.", "The garden was white with frost.", "Mia's Mom made cocoa."]) === null, "Whitespace and the page the words fall on are compared.");
  check(firstTextMismatch(story, [pages[0]!, pages[2]!])?.page === 2, "A missing page isn't found where it is missing.");
  // The words stop matching where the dropped sentence should have been: the next page.
  check(firstTextMismatch(story, [pages[0]!, "She looked out of the window.", pages[2]!])?.page === 3, "A dropped sentence goes unnoticed.");
  check(firstTextMismatch(story, [pages[0]!, pages[0]!, pages[1]!, pages[2]!])?.page === 2, "A repeated page goes unnoticed.");
  check(firstTextMismatch(story, [pages[0]!, "She peeked outside. The garden was frosty.", pages[2]!])?.page === 2, "A reworded page goes unnoticed.");
  check(firstTextMismatch(story, [pages[0]!, pages[1]!])?.page === 3, "Words left over after the last page go unnoticed.");
  check(firstTextMismatch(story, [pages[0]!, "", pages[1]!, pages[2]!]) === null, "A wordless page is read as a missing one.");

  const marked = storyForPages(readManuscript("Page 1\nMaya woke up.\n\nPage 2\nShe ran outside."));
  check(marked.includes("--- page break ---"), "The page plan isn't shown where the parent's pages begin.");
  check(firstTextMismatch(marked, ["Maya woke up.", "She ran outside."]) === null, "A break marker counts as story text.");
  check(firstTextMismatch(marked, ["Maya woke up.", "--- page break ---\nShe ran outside."])?.page === 2, "A printed break marker goes unnoticed.");
  check(squash("e\u0301") === squash("\u00e9"), "Accents typed two ways compare as different words.");
}

// --- Verse -----------------------------------------------------------------------------------------------

const VERSE = "Der Mond schien hell,\nder Wind ging schnell.\n\nDie Katze lief fort,\nan einen stillen Ort.\n\nDa kam der Morgen, rosa und weit, und alle Tiere waren bereit für den neuen Tag.";
{
  check(isVerseBlock("Der Mond schien hell,\nder Wind ging schnell."), "A couplet isn't read as verse.");
  check(!isVerseBlock("Mia woke up early."), "A single line is read as verse.");
  const wrapped = "Mia looked out of the window and saw that the whole garden was white with\nfrost, every leaf and every branch, and the little pond had turned into glass.";
  check(!isVerseBlock(wrapped), "A hard-wrapped paragraph is read as verse.");
  check(verseBlocks(VERSE).length === 2, `Expected two stanzas, got ${verseBlocks(VERSE).length}.`);

  const whole = ["Der Mond schien hell,\nder Wind ging schnell.", "Die Katze lief fort,\nan einen stillen Ort.", "Da kam der Morgen, rosa und weit, und alle Tiere waren bereit für den neuen Tag."];
  check(splitVerseBlocks(VERSE, whole).length === 0, "Whole stanzas are reported as cut.");
  const cut = ["Der Mond schien hell,", "der Wind ging schnell.\n\nDie Katze lief fort,\nan einen stillen Ort.", whole[2]!];
  check(firstTextMismatch(VERSE, cut) === null, "A cut stanza changes the words.");
  const found = splitVerseBlocks(VERSE, cut);
  check(found.length === 1 && found[0]!.page === 1, `A stanza cut over two pages isn't found: ${JSON.stringify(found)}.`);
  const together = ["Der Mond schien hell,\nder Wind ging schnell.\n\nDie Katze lief fort,\nan einen stillen Ort.", whole[2]!];
  check(splitVerseBlocks(VERSE, together).length === 0, "Two stanzas on one page are reported as cut.");
}

// --- Cutting the story into pages -------------------------------------------------------------------------

{
  const cuts = splitStoryIntoPages(VERSE, { wordsPerPage: 10 });
  check(firstTextMismatch(VERSE, cuts) === null, `The cut pages don't carry the words: ${JSON.stringify(cuts)}.`);
  check(splitVerseBlocks(VERSE, cuts).length === 0, "The cut divides a stanza.");
  check(cuts.length >= 2, "A story of three blocks is one page.");

  const prose = Array.from({ length: 12 }, (_, i) => `Sentence number ${i + 1} is here.`).join(" ");
  const pagesOfProse = splitStoryIntoPages(prose, { wordsPerPage: 10 });
  check(firstTextMismatch(prose, pagesOfProse) === null, "A long paragraph loses words when it is cut.");
  check(pagesOfProse.length > 1 && pagesOfProse.every((page) => /\.$/.test(page)), "A long paragraph is cut inside a sentence.");

  const own = storyForPages(readManuscript("Page 1\nMaya woke up. She stretched.\n\nPage 2\nShe ran outside."));
  const ownCut = splitStoryIntoPages(own, { wordsPerPage: 40 });
  check(ownCut.length === 2 && ownCut[1] === "She ran outside.", `The parent's pages aren't kept: ${JSON.stringify(ownCut)}.`);

  const japanese = "あさになりました。ミアはおきました。\n\nまどのそとはしろでした。にわにしもがおりていました。";
  const japaneseCut = splitStoryIntoPages(japanese, { wordsPerPage: 6 });
  check(firstTextMismatch(japanese, japaneseCut) === null, "Text without spaces loses words when it is cut.");
  check(splitStoryIntoPages(japanese, { wordsPerPage: 6, pages: 4 }).length >= 2, "A page target isn't read.");
  check(splitStoryIntoPages("", { wordsPerPage: 10 }).length === 0, "An empty story is cut into pages.");
}

// --- Where a page turn costs least ------------------------------------------------------------------------

{
  const words = (story: string, pages: string[]) => firstTextMismatch(story, pages) === null;

  // Lines are atoms, and a comma at the end of a line means its sentence goes on.
  const four = "Roses are red,\nviolets are blue.\nSugar is sweet,\nand so are you.";
  const atoms = atomsOf(four);
  check(atoms.length === 4 && atoms.every((a) => a.line), "The lines of a stanza are not read as lines.");
  check(atoms[0]!.open && !atoms[1]!.open && atoms[2]!.open && !atoms[3]!.open, "A line that goes on into the next isn't told from one that ends a sentence.");
  const structural = structuralTies(atoms);
  check(structural.filter((t) => t.kind === "stanza").length === 3, "The lines of one stanza aren't tied.");
  check(structural.filter((t) => t.kind === "sentence").length === 2, "A sentence over a line break isn't tied.");

  // Four lines in two couplets: whole, then 2 + 2, then the cheapest of 1 + 1 + 2, then one to a page.
  const pagesOf = (n: number) => splitStoryIntoPages(four, { wordsPerPage: 40, pages: n });
  check(pagesOf(1).length === 1 && words(four, pagesOf(1)), "Four lines don't make one page.");
  const two = pagesOf(2);
  check(two.length === 2 && two[0] === "Roses are red,\nviolets are blue." && two[1] === "Sugar is sweet,\nand so are you.", `Four lines aren't cut 2 + 2: ${JSON.stringify(two)}.`);
  const three = pagesOf(3);
  check(three.length === 3 && words(four, three) && three.some((p) => p.includes("\n")), `Three pages from four lines don't keep a pair: ${JSON.stringify(three)}.`);
  const fourPages = pagesOf(4);
  check(fourPages.length === 4 && fourPages.every((p) => !p.includes("\n")) && words(four, fourPages), `Four pages from four lines aren't one line each: ${JSON.stringify(fourPages)}.`);
  check(pagesOf(9).length === 4, "More pages than lines make an empty page.");
  check(optimalCuts(atoms, structural, { pieces: 2, target: 10, balance: true }).ends.join() === "2,4", "The cheapest cut of two couplets isn't between them.");

  // A story stretched over twice its couplets parts each pair once and loses nothing.
  const couplets = Array.from({ length: 12 }, (_, i) => `Line one of couplet ${i + 1},\nline two of couplet ${i + 1}.`).join("\n\n");
  const stretched = splitStoryIntoPages(couplets, { wordsPerPage: 20, pages: 24 });
  check(stretched.length === 24 && words(couplets, stretched), `A stretch to 24 pages isn't 24 pages: ${stretched.length}.`);
  const natural = splitStoryIntoPages(couplets, { wordsPerPage: 20 });
  check(natural.length === 12 && natural.every((p) => p.includes("\n")), "A story with no stretch parts a couplet.");
  const tight = splitStoryIntoPages(couplets, { wordsPerPage: 20, pages: 12 });
  check(tight.length === 12 && tight.every((p) => p.includes("\n")), "Twelve pages for twelve couplets parts a couplet.");
  const between = splitStoryIntoPages(couplets, { wordsPerPage: 20, pages: 18 });
  check(between.length === 18 && between.filter((p) => !p.includes("\n")).length === 12, "Eighteen pages for twelve couplets don't part exactly six of them.");

  // Rhymes in an order only a reader hears (ABAB) are cut so that the fewest are parted.
  const abab = "The sun was warm and bright,\nthe river ran so wide,\nwe played until the night,\nwith friends along the tide.";
  const rhymes: Tie[] = [{ a: 0, b: 2, kind: "rhyme", weight: 30 }, { a: 1, b: 3, kind: "rhyme", weight: 30 }];
  const aban = splitStoryIntoPages(abab, { wordsPerPage: 40, pages: 2, ties: rhymes });
  check(aban[0] === "The sun was warm and bright," || aban[1] === "with friends along the tide.", `ABAB is cut through both rhymes: ${JSON.stringify(aban)}.`);
  const aabb = "The cat sat on the mat,\nand wore a funny hat.\nThe dog ran in the park,\nand barked until it's dark.";
  const pairs: Tie[] = [{ a: 0, b: 1, kind: "rhyme", weight: 30 }, { a: 2, b: 3, kind: "rhyme", weight: 30 }];
  const aabbPages = splitStoryIntoPages(aabb, { wordsPerPage: 40, pages: 2, ties: pairs });
  check(aabbPages.length === 2 && aabbPages[0]!.split("\n").length === 2, `AABB isn't cut between its pairs: ${JSON.stringify(aabbPages)}.`);

  // A rhyme told in prose: two sentences of one paragraph stay together when one page has to go.
  const told = "The fox met a crow.\n\nThe crow said hello, you know. The fox said bye, oh my.\n\nThey both went home.";
  const toldAtoms = atomsOf(told);
  check(toldAtoms.length === 4, `A paragraph of two sentences isn't two atoms: ${toldAtoms.length}.`);
  const keep = splitStoryIntoPages(told, { wordsPerPage: 6, pages: 3, ties: [{ a: 1, b: 2, kind: "rhyme", weight: 30 }] });
  check(keep.length === 3 && keep.some((p) => p.includes("hello, you know. The fox said bye")), `A tied rhyme in prose is parted: ${JSON.stringify(keep)}.`);

  // A reveal begins a left-hand page: page 1 is a right-hand page, so an even one.
  const hunt =
    "Grandma Rose looked for Cat.\n\nIs Cat under the bed?\n\nNo, only a slipper.\n\nIs Cat in the basket?\n\nNo, just blue yarn.\n\nThere is Cat, on the warm chair!";
  const huntTurns = sanitizeTurns([{ setup: 2, reveal: 3 }, { setup: 4, reveal: 5 }], atomsOf(hunt));
  check(huntTurns.length === 2, `Sane turns are dropped: ${JSON.stringify(huntTurns)}.`);
  const plain = splitStoryIntoPages(hunt, { wordsPerPage: 6, pages: 4 });
  const turned = splitStoryIntoPages(hunt, { wordsPerPage: 6, pages: 4, turns: huntTurns });
  const startsEven = (pages: string[], words: string) => pages.findIndex((p) => p.startsWith(words)) % 2 === 1;
  check(turned.length === 4 && startsEven(turned, "No, only a slipper") && startsEven(turned, "No, just blue yarn"), `A reveal doesn't begin a left-hand page: ${JSON.stringify(turned)} (without turns: ${JSON.stringify(plain)}).`);
  const huntNatural = splitStoryIntoPages(hunt, { wordsPerPage: 6, turns: huntTurns });
  check(startsEven(huntNatural, "No, only a slipper") && startsEven(huntNatural, "No, just blue yarn"), `With no page count, a reveal doesn't begin a left-hand page: ${JSON.stringify(huntNatural)}.`);
  check(huntNatural.join(" ").replace(/\s+/g, " ") === hunt.replace(/\s+/g, " "), "Cutting for reveals changes the words.");
  // A stanza is never cut for a reveal.
  const sung = "Is Cat in the box?\nNo, only socks!";
  const sungPages = splitStoryIntoPages(sung, { wordsPerPage: 4, pages: 1, turns: sanitizeTurns([{ setup: 1, reveal: 2 }], atomsOf(sung)) });
  check(sungPages.length === 1, `A stanza is cut for a reveal: ${JSON.stringify(sungPages)}.`);
  const sungTwo = splitStoryIntoPages("Hello there.\n\n" + sung, { wordsPerPage: 4, pages: 2, turns: sanitizeTurns([{ setup: 2, reveal: 3 }], atomsOf("Hello there.\n\n" + sung)) });
  check(sungTwo.some((p) => p.includes("box?\nNo, only socks!")), `A stanza is cut for a reveal: ${JSON.stringify(sungTwo)}.`);
  // Nonsense turns are dropped; a reported tie between a setup and its reveal gives way.
  check(sanitizeTurns([{ setup: 3, reveal: 2 }, { setup: 1, reveal: 99 }, { setup: "a" }, { setup: 1, reveal: 2 }, { setup: 2, reveal: 2 }], atomsOf(hunt)).length === 1, "A nonsense turn is kept.");
  check(JSON.stringify(tiesAcrossTurns([{ a: 1, b: 2, kind: "thought", weight: 40 }, { a: 4, b: 5, kind: "pattern", weight: 15 }], huntTurns)) === JSON.stringify([{ a: 4, b: 5, kind: "pattern", weight: 15 }]), "A tie that holds a reveal to its setup is kept.");
  // A run of questions and answers stays tied everywhere but before its setups and reveals.
  const run = tiesAcrossTurns([{ a: 0, b: 5, kind: "pattern", weight: 15 }], huntTurns);
  check(JSON.stringify(run.map((t) => [t.a, t.b])) === "[[4,5]]", `A run across turns isn't freed before its setups and reveals: ${JSON.stringify(run)}.`);
  const cutRun = splitStoryIntoPages(hunt, { wordsPerPage: 6, pages: 4, ties: run, turns: huntTurns });
  check(startsEven(cutRun, "No, only a slipper") && startsEven(cutRun, "No, just blue yarn"), `A reported run holds a reveal on its setup's page: ${JSON.stringify(cutRun)}.`);
  const bath = "Is Duck under the bubbles?\n\nNo! That is the sponge. Squish!\n\nIs Duck behind the tap?\n\nNo! That is a boat. Toot!\n\nMama is at work.";
  const bathAtoms = atomsOf(bath);
  const bathTurns = sanitizeTurns([{ setup: 1, reveal: 2 }, { setup: 5, reveal: 6 }], bathAtoms);
  const bathTies = tiesAcrossTurns(sanitizeTies([{ a: 1, b: 5, kind: "pattern" }, { a: 2, b: 6, kind: "refrain" }], bathAtoms), bathTurns);
  const bathPages = splitStoryIntoPages(bath, { wordsPerPage: 4, pages: 6, ties: bathTies, turns: bathTurns });
  check(startsEven(bathPages, "No! That is the sponge") && startsEven(bathPages, "No! That is a boat"), `Two turns in a row don't both hide behind a page turn: ${JSON.stringify(bathPages)}.`);
  check(JSON.stringify(pagesOfAtoms(hunt, ["Grandma Rose looked for Cat.", "", "Is Cat under the bed? No, only a slipper.", "Is Cat in the basket?", "No, just blue yarn. There is Cat, on the warm chair!"])) === "[0,2,2,3,4,4]", "Atoms are put on the wrong pages.");

  // The author's own pages are never crossed, however many pages are asked for, and a language with no spaces has none put in.
  const marked = storyForPages(readManuscript("Page 1\nA one. A two. A three.\n\nPage 2\nB one. B two."));
  const markedPages = splitStoryIntoPages(marked, { wordsPerPage: 40, pages: 2 });
  check(markedPages.length === 2 && markedPages[0]!.startsWith("A one") && markedPages[1]!.startsWith("B one"), `A page of the author's is crossed: ${JSON.stringify(markedPages)}.`);
  const markedMore = splitStoryIntoPages(marked, { wordsPerPage: 40, pages: 4 });
  check(markedMore.length === 4 && markedMore[0]!.startsWith("A") && markedMore[1]!.startsWith("A") && markedMore[3]!.startsWith("B"), `Pages asked for beyond the author's two aren't cut inside them: ${JSON.stringify(markedMore)}.`);
  check(markedMore.slice(0, 2).every((p) => !p.includes("B")), "A page of the author's second part holds words of the first.");
  const japanese = "あさになりました。ミアはおきました。";
  check(splitStoryIntoPages(japanese, { wordsPerPage: 40 })[0] === japanese, "A space is put between sentences written without them.");
  const japaneseTwo = splitStoryIntoPages(japanese, { wordsPerPage: 40, pages: 2 });
  check(japaneseTwo.length === 2 && words(japanese, japaneseTwo), "A sentence in Japanese is lost when it is cut.");
}

// --- Reading a plan's page turns --------------------------------------------------------------------------

{
  const COUPLETS = "Der Mond schien hell,\nder Wind ging schnell.\n\nDie Katze lief fort,\nan einen stillen Ort.";
  const lines = ["Der Mond schien hell,", "der Wind ging schnell.", "Die Katze lief fort,", "an einen stillen Ort."];
  const whole = inspectCuts(COUPLETS, [lines.slice(0, 2).join("\n"), lines.slice(2).join("\n")]);
  check(whole !== null && whole.excess.length === 0 && whole.cost === 0, "Two couplets on two pages are reported as cut.");

  // Four pages from four lines have to part both couplets: that costs nothing more than any plan could.
  const forced = inspectCuts(COUPLETS, lines);
  check(forced !== null && forced.excess.length === 0 && forced.cost === forced.optimum && forced.cost > 0, "A stretch that can't avoid parting a couplet is reported.");

  // Three pages need only one couplet parted. Parting both is more than it takes.
  const needless = inspectCuts(COUPLETS, [lines[0]!, `${lines[1]}\n\n${lines[2]}`, lines[3]!]);
  check(needless !== null && needless.excess.length > 0 && needless.cost > needless.optimum, "A plan that parts both couplets when one would do isn't reported.");
  const cheap = inspectCuts(COUPLETS, [lines.slice(0, 2).join("\n"), lines[2]!, lines[3]!]);
  check(cheap !== null && cheap.excess.length === 0, "A plan that parts only the one couplet it has to is reported.");

  // A turn in the middle of a line is the worst there is, and is found on the page that ends there.
  const mid = inspectCuts(COUPLETS, ["Der Mond schien", "hell,\nder Wind ging schnell.\n\nDie Katze lief fort,\nan einen stillen Ort."]);
  check(mid !== null && mid.excess.length === 1 && mid.excess[0]!.page === 1 && mid.excess[0]!.kind === "sentence", "A page that ends inside a line isn't found.");

  // A refrain that comes back isn't mistaken for its first telling.
  const REFRAIN = "Ho ho, said the owl,\nho ho, said the night.\n\nThe moon came up slow.\n\nHo ho, said the owl,\nho ho, said the night.";
  const refrainPages = ["Ho ho, said the owl,\nho ho, said the night.", "The moon came up slow.", "Ho ho, said the owl,\nho ho, said the night."];
  const refrain = inspectCuts(REFRAIN, refrainPages);
  check(refrain !== null && refrain.cost === 0 && refrain.excess.length === 0, "A repeated refrain is read as cut.");
  check(inspectCuts(REFRAIN, [refrainPages[1]!, refrainPages[0]!, refrainPages[2]!]) === null, "Pages that don't line up with the story are judged.");

  // A model's ties count when they are given, and not otherwise.
  const ABAB = "The sun was warm and bright,\nthe river ran so wide,\nwe played until the night,\nwith friends along the tide.";
  const abab = [ "The sun was warm and bright,\nthe river ran so wide,", "we played until the night,\nwith friends along the tide." ];
  const rhymes: Tie[] = [{ a: 0, b: 2, kind: "rhyme", weight: 30 }, { a: 1, b: 3, kind: "rhyme", weight: 30 }];
  check(inspectCuts(ABAB, abab)?.excess.length === 0, "Two halves of a stanza are reported without any ties.");
  check((inspectCuts(ABAB, abab, { ties: rhymes })?.excess.length ?? 0) > 0, "Parting both rhymes isn't reported when the rhymes are known.");
  check(inspectCuts("One. Two. Three.", ["One. Two.", "Three."])?.excess.length === 0, "A story of prose is held to its cuts.");

  // Ties from a model are only kept when they make sense; its numbers count from 1.
  const sample = atomsOf("Roses are red,\nviolets are blue.\nSugar is sweet,\nand so are you.\n\nPage two starts here.");
  const kept = sanitizeTies(
    [
      { a: 1, b: 2, kind: "rhyme" },
      { a: 1, b: 2, kind: "rhyme" },
      { a: 3, b: 4, kind: "poem" },
      { a: 0, b: 2, kind: "rhyme" },
      { a: 2, b: 99, kind: "refrain" },
      { a: 4, b: 3, kind: "rhyme" },
      { a: 1.5, b: 3, kind: "rhyme" },
      "nothing",
      { a: 3, b: 4, kind: "thought" },
    ],
    sample,
  );
  check(kept.length === 2 && kept[0]!.a === 0 && kept[0]!.b === 1 && kept[1]!.kind === "thought", `A model's ties aren't read as they should: ${JSON.stringify(kept)}.`);
  check(sanitizeTies("nothing", sample).length === 0 && sanitizeTies(undefined, sample).length === 0, "Ties that aren't a list are read.");
}

// --- Who is on a page -------------------------------------------------------------------------------------

{
  check(matchAnchorNames(["Mia"], CAST).ids[0] === MIA.id, "An exact name isn't matched.");
  check(matchAnchorNames(["mia's mom"], CAST).ids[0] === MOM.id, "A name in other capitals isn't matched.");
  const teddy = matchAnchorNames(["Mia (the girl)"], CAST);
  check(teddy.ids.length === 1 && teddy.ids[0] === MIA.id, "A name with an aside isn't matched to the one person in it.");
  const two = matchAnchorNames(["Mia and Teddy"], CAST);
  check(two.ids.length === 0 && two.unmatched.length === 1, "A name that could be two people is guessed.");
  const nobody = matchAnchorNames(["Grandma"], CAST);
  check(nobody.ids.length === 0 && nobody.unmatched[0] === "Grandma", "A stranger is matched to someone.");
  check(matchAnchorNames(["Mi"], [MIA]).ids.length === 0, "Part of a word is matched to a person.");

  check(anchorsNamedOnPage("Mia's Mom made cocoa.", CAST).map((a) => a.name).join() === "Mia's Mom", "A longer name also names the shorter one inside it.");
  check(anchorsNamedOnPage("Mia hugged Mia's Mom.", CAST).map((a) => a.name).join() === "Mia,Mia's Mom", "Two people named on one page aren't both found.");
  check(anchorsNamedOnPage("The Miami sun was warm.", CAST).length === 0, "Part of a word names someone.");
  check(anchorsNamedOnPage("MIA sat with teddy.", CAST).map((a) => a.name).join() === "Mia,Teddy", "A name in other capitals isn't found.");

  const doc: ScreenplayDoc = {
    notes: "",
    frontCover: { title: "T", illustration: "A cover.", anchorIds: [], anchorNames: [] },
    spreads: [
      { id: "1", kind: "single", text: "Mia woke up.", illustration: "Mia wakes. Teddy sits by her.", layoutNote: "", anchorIds: [], anchorNames: [] },
    ],
  };
  const done = completeScreenplayCast(doc, CAST, ["Mia"]);
  check(done.spreads[0]!.anchorIds.join() === `${MIA.id},${TEDDY.id}`, "Who the words and the brief name isn't put on the page.");
  check(done.spreads[0]!.anchorNames?.join() === "Mia,Teddy", "The names aren't kept beside the ids.");
  check(done.frontCover?.anchorIds.join() === MIA.id, "The hero isn't put on the front cover.");
  check(completeScreenplayCast(done, CAST, ["Mia"]) .spreads[0] === done.spreads[0], "Completing a complete plan changes it.");
}

// --- Checking a plan --------------------------------------------------------------------------------------

const BAND = resolveAudienceProfile("4-5");
const STORY = "Mia woke up early.\n\nShe looked out of the window. The garden was white with frost.\n\nMia's Mom made cocoa.";

function plan(texts: string[], extra: Partial<ScreenplayDoc["spreads"][number]>[] = []): ScreenplayDoc {
  return {
    notes: "",
    frontCover: { title: "T", illustration: "Cover.", anchorIds: [MIA.id], anchorNames: ["Mia"] },
    spreads: texts.map((text, i) => ({
      id: `s${i}`,
      kind: "single" as const,
      text,
      illustration: `Picture ${i + 1}.`,
      layoutNote: "",
      anchorIds: [MIA.id],
      anchorNames: ["Mia"],
      ...(extra[i] ?? {}),
    })),
  };
}

function inspect(doc: ScreenplayDoc, over: Partial<Parameters<typeof inspectScreenplay>[0]> = {}) {
  return inspectScreenplay({
    doc,
    anchors: CAST,
    story: STORY,
    exact: true,
    checkText: true,
    profile: BAND,
    wordFactor: 1,
    names: [],
    wordlessAllowed: 0,
    ...over,
  });
}

{
  const good = plan(["Mia woke up early.", "She looked out of the window. The garden was white with frost.", "Mia's Mom made cocoa."]);
  const clean = inspect(good);
  check(clean.problems.length === 0 && clean.instruction === "", `A good plan has problems: ${JSON.stringify(clean.problems)}.`);

  const reworded = inspect(plan(["Mia woke up early.", "She peeked outside.", "Mia's Mom made cocoa."]));
  check(reworded.problems[0]?.code === "text-mismatch" && reworded.problems[0].page === 2, "A reworded page isn't reported on its page.");
  check(reworded.score >= 100, "Losing the words doesn't outweigh everything else.");
  check(inspect(plan(["Mia woke up early.", "She peeked outside.", "x"]), { checkText: false }).problems.every((p) => p.code !== "text-mismatch"), "Words are measured against the story when an edit asked to change them.");
  check(inspect(plan(["a", "b"]), { exact: false }).problems.every((p) => p.code !== "text-mismatch"), "A plan that may reword is measured against the story.");

  const verseCut = inspectScreenplay({
    doc: plan(["Der Mond schien hell,", "der Wind ging schnell.\n\nDie Katze lief fort,\nan einen stillen Ort.", "Da kam der Morgen, rosa und weit, und alle Tiere waren bereit für den neuen Tag."]),
    anchors: CAST, story: VERSE, exact: true, checkText: true, profile: BAND, wordFactor: 1, names: [], wordlessAllowed: 0,
  });
  check(verseCut.problems.some((p) => p.code === "verse-split" && p.page === 1), "A cut stanza isn't reported.");

  // A reveal facing its setup is reported; one behind a page turn is not.
  const peek = "Mia looked for Teddy.\n\nIs Teddy under the bed?\n\nNo, just a sock.\n\nThere he is!";
  const peekTurns = sanitizeTurns([{ setup: 2, reveal: 3 }], atomsOf(peek));
  const facing = inspect(plan(["Mia looked for Teddy.", "Is Teddy under the bed?", "No, just a sock.", "There he is!"]), { story: peek, turns: peekTurns });
  check(facing.problems.some((p) => p.code === "reveal-facing" && p.page === 3), `A reveal facing its setup isn't reported: ${JSON.stringify(facing.problems)}.`);
  const samePage = inspect(plan(["Mia looked for Teddy.", "Is Teddy under the bed? No, just a sock.", "There he is!"]), { story: peek, turns: peekTurns });
  check(samePage.problems.some((p) => p.code === "reveal-facing" && /same page/.test(p.message)), "A reveal on its setup's page isn't reported.");
  const behind = inspect(plan(["Mia looked for Teddy. Is Teddy under the bed?", "No, just a sock.", "There he is!"]), { story: peek, turns: peekTurns });
  check(!behind.problems.some((p) => p.code === "reveal-facing"), `A reveal behind a page turn is reported: ${JSON.stringify(behind.problems)}.`);

  // The camera is a sequence: a third page in a row with the same shot is a craft problem, never a repair.
  const cam = (size: "wide" | "medium" | "close", adds = "A cat watches from the shelf.") => ({ shot: { size, angle: "eye" as const }, adds });
  const goodTexts = ["Mia woke up early.", "She looked out of the window. The garden was white with frost.", "Mia's Mom made cocoa."];
  const same = inspect(plan(goodTexts, [cam("medium"), cam("medium"), cam("medium")]));
  check(same.problems.some((p) => p.code === "shot-run" && p.page === 3) && same.instruction === "", `Three pages with one camera aren't scored, or send the plan back: ${JSON.stringify(same.problems)}.`);
  const varied = inspect(plan(goodTexts, [cam("wide"), cam("medium"), cam("close")]));
  check(varied.problems.length === 0, `A varied, rich plan has problems: ${JSON.stringify(varied.problems)}.`);
  const bare = inspect(plan(goodTexts, [cam("wide"), cam("medium", ""), cam("close")]));
  check(bare.problems.some((p) => p.code === "adds-missing" && p.page === 2) && bare.score > varied.score && bare.instruction === "", "A picture that adds nothing isn't scored, or sends the plan back.");
  check(!inspect(plan(goodTexts)).problems.some((p) => p.code === "adds-missing"), "A plan made before cameras were planned is held to them.");

  // A clue faces its find: reported, as a picture-only repair. Behind a page turn it is fine.
  const clue = { hints: [{ anchorId: TEDDY.id, hint: "one ear pokes out" }], anchorIds: [MIA.id, TEDDY.id] };
  const find = { anchorIds: [MIA.id, TEDDY.id] };
  const peekPlan = (extra: Partial<ScreenplayDoc["spreads"][number]>[]) =>
    inspect(plan(["Mia looked for Teddy.", "Is Teddy under the bed?", "No, just a sock.", "There he is!"], extra), { story: peek });
  const clueFacing = peekPlan([{}, clue, find, {}]);
  check(clueFacing.problems.some((p) => p.code === "clue-facing" && p.page === 2) && clueFacing.instruction.includes("clue of Teddy"), `A clue facing its find isn't sent back: ${JSON.stringify(clueFacing.problems)}.`);
  check(!peekPlan([{}, {}, clue, find]).problems.some((p) => p.code === "clue-facing"), "A clue behind a page turn from its find is reported.");

  // A long book with no side story, or one that shows on too few pages, scores lower but is never sent back.
  const eight = Array.from({ length: 8 }, (_, i) => `Page words ${i + 1}.`);
  const eightStory = eight.join("\n\n");
  const cams = (steps: number) => eight.map((_, i) => ({ ...cam(i % 2 ? "wide" : "close"), ...(i < steps ? { sideStep: "The snail moves on." } : {}) }));
  const none = inspect(plan(eight, cams(0)), { story: eightStory });
  check(none.problems.some((p) => p.code === "side-story-thin") && none.instruction === "", "A long book with no side story isn't scored, or is sent back.");
  const rich = inspect({ ...plan(eight, cams(6)), sideStory: { look: "a tiny snail with a blue shell", arc: "It crosses the garden." } }, { story: eightStory });
  check(!rich.problems.some((p) => p.code === "side-story-thin"), `A side story on most pages is reported: ${JSON.stringify(rich.problems)}.`);
  check(!inspect(plan(["Mia looked for Teddy.", "Is Teddy under the bed?", "No, just a sock.", "There he is!"]), { story: peek }).problems.some((p) => p.code === "reveal-facing"), "Reveals are reported with no turns read.");

  const unknown = inspect(good, { names: [{ page: 2, name: "Grandma", kind: "unknown" }, { page: 3, name: "Mia and Teddy", kind: "ambiguous" }] });
  check(unknown.problems.length === 2 && unknown.instruction.includes("Grandma") && unknown.instruction.includes("Mia's Mom"), "A name that isn't in the cast isn't sent back with the names that are.");

  const crowded = plan(["Mia woke up early.", "She looked out of the window. The garden was white with frost.", "Mia's Mom made cocoa."], [
    {},
    { anchorIds: [MIA.id, MOM.id, TEDDY.id, "x1", "x2"] },
  ]);
  const manyFigures = inspect({ ...crowded, spreads: crowded.spreads.map((s, i) => (i === 1 ? { ...s, anchorIds: ["a", "b", "c", "d", "e"] } : s)) }, {
    anchors: ["a", "b", "c", "d", "e"].map((id) => ({ ...anchor(id.toUpperCase()), id })),
  });
  check(manyFigures.problems.some((p) => p.code === "too-many-figures" && p.page === 2), "Five characters in one picture aren't reported.");

  const noBrief = inspect(plan(["Mia woke up early.", "She looked out of the window. The garden was white with frost.", "Mia's Mom made cocoa."], [{ illustration: "  " }]));
  check(noBrief.problems.some((p) => p.code === "empty-brief" && p.page === 1), "An empty picture brief isn't reported.");

  const spreadFirst = inspect(plan(["Mia woke up early.", "She looked out of the window. The garden was white with frost.", "Mia's Mom made cocoa."], [{ kind: "spread" }]));
  check(spreadFirst.problems.some((p) => p.code === "spread-misplaced" && p.page === 1), "A spread that starts on a right-hand page isn't reported.");

  const empty = inspect(plan(["Mia woke up early.", "", "She looked out of the window. The garden was white with frost. Mia's Mom made cocoa."]));
  check(empty.problems.some((p) => p.code === "empty-text" && p.page === 2), "A page with no words and no reason isn't reported.");
  const wordless = inspect(plan(["Mia woke up early.", "", "She looked out of the window. The garden was white with frost. Mia's Mom made cocoa."], [{}, { wordless: true }]), { wordlessAllowed: 1 });
  check(wordless.problems.length === 0, `A wordless page on purpose is a problem: ${JSON.stringify(wordless.problems)}.`);
  const tooMany = inspect(plan(["Mia woke up early.", "", "She looked out of the window. The garden was white with frost. Mia's Mom made cocoa."], [{}, { wordless: true }]), { wordlessAllowed: 0 });
  check(tooMany.problems.some((p) => p.code === "wordless-misuse"), "A wordless page in a book that allows none isn't reported.");
  const opening = inspect(plan(["", "Mia woke up early. She looked out of the window. The garden was white with frost.", "Mia's Mom made cocoa."], [{ wordless: true }]), { wordlessAllowed: 2 });
  check(opening.problems.some((p) => p.code === "wordless-misuse" && p.page === 1), "A wordless first page isn't reported.");

  check(wordlessAllowance(24, { exact: true, independent: false }) === 0, "The author's own words get a wordless page.");
  check(wordlessAllowance(24, { exact: false, independent: true }) === 0, "A first reader gets a wordless page.");
  check(wordlessAllowance(24, { exact: false, independent: false }) === 3 && wordlessAllowance(7, { exact: false, independent: false }) === 0, "The wordless allowance isn't one in eight.");

  // The author's words are never shortened to fit a limit.
  const long = Array.from({ length: 400 }, () => "word").join(" ");
  const heavy = inspectScreenplay({ ...{ doc: plan([long]), anchors: CAST, story: long, exact: true, checkText: true, profile: BAND, wordFactor: 1, names: [], wordlessAllowed: 0 } });
  check(heavy.problems.some((p) => p.code === "over-density" && !p.repair), "Too many words on a page of the author's own story is sent back for rewriting.");
  const heavyFree = inspectScreenplay({ doc: plan([long]), anchors: CAST, story: long, exact: false, checkText: true, profile: BAND, wordFactor: 1, names: [], wordlessAllowed: 0 });
  check(heavyFree.problems.some((p) => p.code === "over-density" && p.repair), "Too many words on a page of a book that may reword isn't sent back.");
}

// --- The age band's numbers, in the book's language -------------------------------------------------------

{
  const plain = resolveAudienceOverlays("4-5", null, null);
  const targeted = resolveAudienceOverlays("4-5", null, null, { hasPageTarget: true });
  check(plain.density.includes("Plan the book to land between"), "The band's own page range is missing without a page target.");
  check(!targeted.density.includes("Plan the book to land between"), "The plan is given two page counts.");
  const german = resolveAudienceOverlays("4-5", null, null, { wordFactor: 0.5 });
  check(german.density !== plain.density, "The words per page don't change with the language.");
  const target = BAND.density.targetWordsPerPage;
  check(german.density.includes(`about ${Math.max(1, Math.round(target * 0.5))} words`), "The words per page aren't scaled by the language's factor.");
  const reading = resolveAudienceOverlays("6-7", "independent", null);
  const other = resolveAudienceOverlays("6-7", "read-aloud", null);
  check(reading.screenplay !== other.screenplay, "How the book is read doesn't reach the page plan.");
  check(reading.screenplay.includes("HOW THIS BOOK IS READ"), "The reading mode isn't labelled.");
  const long = Array.from({ length: 150 }, () => "word").join(" ");
  const densityDoc = plan([long]);
  check(inspectScreenplayDensity(densityDoc, BAND, 1).overLimit.length === 1, "A page of 150 words isn't over the limit.");
  check(inspectScreenplayDensity(densityDoc, BAND, 100).overLimit.length === 0, "The page limit isn't scaled by the language's factor.");
}

// --- Printing ---------------------------------------------------------------------------------------------

{
  const doc = plan(["a", "b", "c", "d", "e"], [{}, {}, { kind: "spread" }, {}, { kind: "spread" }]);
  check(paginate(doc).issues.length >= 1, "The case has no misplaced spread.");
  const { doc: fixed, changed } = fitSpreadsToPages(doc);
  check(paginate(fixed).valid, "The plan is still not printable.");
  check(fixed.spreads.length === doc.spreads.length, "A page was added to make the plan printable.");
  check(fixed.spreads.every((s) => s.text), "A page lost its words.");
  check(changed.length >= 1 && fixed.spreads[changed[0]!]!.kind === "single", "The misplaced spread didn't become a single page.");
  const ok = plan(["a", "b", "c"], [{}, { kind: "spread" }]);
  check(fitSpreadsToPages(ok).doc === ok, "A printable plan is changed.");
}

// --- Reading the words back from a page -------------------------------------------------------------------

{
  const couplet = "Der Mond schien hell,\nder Wind ging schnell.";
  check(textFromParagraphs(wordParagraphs(couplet)) === couplet, "A line break inside a paragraph doesn't survive a page's text box.");
  check(textFromParagraphs(wordParagraphs("A.\n\nB.")) === "A.\n\nB.", "A blank line doesn't make a paragraph.");
}

// --- The whole thing, with a stubbed model ----------------------------------------------------------------

type Spread = {
  kind: "single" | "spread";
  text: string;
  illustration: string;
  layoutNote: string;
  continuity: string;
  wardrobe: { anchor: string; outfit: string }[];
  wordless: boolean;
  anchors: string[];
  offstage?: string[];
  hints?: { anchor: string; hint: string }[];
};

function reply(texts: string[], over: Partial<Spread>[] = []): unknown {
  return {
    notes: "Soft winter light.",
    frontCover: { title: "Frost", subtitle: "", illustration: "A frosty garden.", anchors: ["Mia"] },
    backCover: { title: "", subtitle: "", illustration: "A quiet window.", anchors: [] },
    spineText: "Frost",
    spreads: texts.map(
      (text, i): Spread => ({
        kind: "single",
        text,
        illustration: `Picture ${i + 1}.`,
        layoutNote: "Wide.",
        continuity: "Morning, indoors.",
        wardrobe: [],
        wordless: false,
        anchors: ["Mia"],
        ...(over[i] ?? {}),
      }),
    ),
  };
}

interface Call {
  system: string;
  user: string;
  temperature?: number;
}

async function run(
  config: Partial<BookConfig>,
  replies: unknown[],
  anchors: Anchor[] = CAST,
  review = false,
): Promise<{ doc: ScreenplayDoc; calls: Call[] }> {
  const calls: Call[] = [];
  const provider = openaiTextProvider as unknown as { generateStructured: (creds: unknown, req: { messages: { content: string }[]; temperature?: number }) => Promise<unknown> };
  const original = provider.generateStructured;
  provider.generateStructured = async (_creds, req) => {
    calls.push({ system: req.messages[0]!.content, user: req.messages[1]!.content, temperature: req.temperature });
    const next = replies[Math.min(calls.length - 1, replies.length - 1)];
    return JSON.parse(JSON.stringify(next));
  };
  try {
    const doc = await generateScreenplay({
      config: { ...createDefaultConfig("en-US"), textModel: { provider: "openai", id: "stub" }, storyBrief: createDefaultStoryBrief("guided"), storyText: STORY, ...config },
      anchors,
      creds: { apiKey: "stub" },
      model: "stub",
      review,
    });
    return { doc, calls };
  } finally {
    provider.generateStructured = original;
  }
}

const PAGES = ["Mia woke up early.", "She looked out of the window. The garden was white with frost.", "Mia's Mom made cocoa."];

{
  const clean = await run({}, [reply(PAGES)]);
  check(clean.calls.length === 1, `A good plan took ${clean.calls.length} calls.`);
  check(clean.doc.spreads.map((s) => s.text).join("|") === PAGES.join("|"), "A good plan's words changed.");
  check(clean.doc.spreads[2]!.anchorIds.includes(MOM.id), "The person the words name isn't on the page.");
  check(clean.doc.spreads.every((s) => s.continuity === "Morning, indoors."), "The continuity note is lost.");
  check(clean.calls[0]!.temperature === 0.2, "The author's words are planned at a high temperature.");
  check(clean.calls[0]!.system.includes("CAST: never add a named"), "The plan isn't told to add nobody.");
  check(clean.calls[0]!.system.includes("NEVER write, show or describe"), "The age band's safety rules don't reach the plan.");
  check(clean.calls[0]!.system.includes("PAGE TURNS") && clean.calls[0]!.system.includes("PICTURES A CHILD WANTS TO LOOK AT AGAIN:") && clean.calls[0]!.system.includes("CONTINUITY:"), "The craft rules don't reach the plan.");
  check(clean.calls[0]!.system.includes("A CHANGED OUTFIT STAYS ON") && !/the palette, the light/.test(clean.calls[0]!.system), "The plan still sets a palette, or drops a changed outfit after one page.");
  check(/never a reason to leave it out/.test(clean.calls[0]!.system), "A short or simple book may still drop its side story.");
  check(clean.calls[0]!.system.includes("Every page carries words"), "The plan may leave a page wordless in the author's own story.");
  check(!clean.calls[0]!.system.includes("VERSE:"), "A story in prose is told it is verse.");
  check(clean.calls[0]!.system.includes("EXACTLY as written"), "The approved story may be reworded.");
}

{
  // The story was reworded: the pages are cut in code, and the model only writes pictures.
  const reworded = reply(["Mia woke up early.", "She peeked outside. The garden was frosty.", "Mia's Mom made cocoa."]);
  const fixed = await run({}, [reworded, reply(["x", "y", "z"], [{ illustration: "Mia wakes." }, { illustration: "The garden." }, { illustration: "Cocoa." }])]);
  check(fixed.calls.length === 2, `A reworded story took ${fixed.calls.length} calls.`);
  check(fixed.calls[1]!.user.includes("THE PAGES ARE ALREADY CUT"), "The second call isn't given the cut pages.");
  check(firstTextMismatch(STORY, fixed.doc.spreads.map((s) => s.text)) === null, `The re-cut plan doesn't carry the story: ${JSON.stringify(fixed.doc.spreads.map((s) => s.text))}.`);
  check(fixed.doc.spreads.length >= 2 && fixed.doc.spreads.every((s) => s.illustration), "A re-cut page has no picture brief.");
}

{
  // A story that is empty gives the words nothing to be held to, so the model's pages stand.
  const none = await run({ storyText: "   " }, [reply(["Something else entirely."])]);
  check(none.calls.length === 1 && none.doc.spreads.length === 1, "A plan for an empty story is not kept as the model wrote it.");
}

{
  // A name that isn't in the cast goes back once, and the better plan wins.
  const stranger = reply(PAGES, [{}, { anchors: ["Mia", "Grandma"] }]);
  const repaired = await run({}, [stranger, reply(PAGES)]);
  check(repaired.calls.length === 2, `A stranger in the plan took ${repaired.calls.length} calls.`);
  check(repaired.calls[1]!.user.includes("Grandma") && repaired.calls[1]!.user.includes("REVISION REQUEST"), "The repair isn't told who was wrong.");
  check(repaired.calls[1]!.temperature === 0.2, "The repair is planned at a high temperature.");

  const stays = await run({}, [stranger, stranger]);
  check(stays.calls.length === 2, "A repair is repeated.");
  check(stays.doc.spreads.map((s) => s.text).join("|") === PAGES.join("|"), "A plan with a stranger lost its words.");
  check(stays.doc.spreads[1]!.anchorIds.join() === MIA.id, "A stranger is given a reference sheet.");

  // A repair that loses the words never wins.
  const worse = await run({}, [stranger, reply(["Mia woke up early.", "Something else.", "Mia's Mom made cocoa."])]);
  check(worse.doc.spreads.map((s) => s.text).join("|") === PAGES.join("|"), "A repair that lost the words was kept.");
}

{
  // A stanza cut across two pages is sent back; the repair keeps it whole.
  const cut = reply(["Der Mond schien hell,", "der Wind ging schnell.\n\nDie Katze lief fort,\nan einen stillen Ort.", "Da kam der Morgen, rosa und weit, und alle Tiere waren bereit für den neuen Tag."]);
  const whole = reply(["Der Mond schien hell,\nder Wind ging schnell.", "Die Katze lief fort,\nan einen stillen Ort.", "Da kam der Morgen, rosa und weit, und alle Tiere waren bereit für den neuen Tag."]);
  const verse = await run({ storyText: VERSE, contentLocale: "de-DE" }, [cut, whole]);
  check(verse.calls.length === 2 && verse.calls[0]!.system.includes("VERSE:"), "Verse isn't told to the plan, or a cut stanza isn't repaired.");
  check(verse.doc.spreads[0]!.text === "Der Mond schien hell,\nder Wind ging schnell.", "The stanza was cut in the end.");

  // A model that keeps cutting the stanza is not asked a third time: the pages are cut in code, the model writes the pictures.
  const stubborn = await run({ storyText: VERSE, contentLocale: "de-DE" }, [cut, cut, whole]);
  check(stubborn.calls.length === 3 && stubborn.calls[2]!.user.includes("THE PAGES ARE ALREADY CUT"), `A stanza the model keeps cutting wasn't re-cut in code: ${stubborn.calls.length} calls.`);
  check(splitVerseBlocks(VERSE, stubborn.doc.spreads.map((s) => s.text)).length === 0, "A re-cut plan still divides a stanza.");
  check(firstTextMismatch(VERSE, stubborn.doc.spreads.map((s) => s.text)) === null, "A re-cut for page turns changed the words.");
  check(stubborn.doc.spreads.every((s) => s.illustration), "A page cut in code has no picture brief.");

  // A page turn that cannot be avoided is not sent back: when the page count asks for more pages than the story has
  // stanzas, the plan that parts the fewest lines is the right one.
  const target = { pages: 3, wordsPerPage: 10, case: "spread" as const };
  const needed = reply(["Der Mond schien hell,\nder Wind ging schnell.", "Die Katze lief fort,", "an einen stillen Ort.", "Da kam der Morgen, rosa und weit, und alle Tiere waren bereit für den neuen Tag."]);
  const stretchedOk = await run({ storyText: VERSE, contentLocale: "de-DE", pageTarget: { ...target, pages: 4 } }, [needed]);
  check(stretchedOk.calls.length === 1, `A stretch that must part one pair was sent back: ${stretchedOk.calls.length} calls.`);
  const wasteful = reply(["Der Mond schien hell,", "der Wind ging schnell.", "Die Katze lief fort,", "an einen stillen Ort.", "Da kam der Morgen, rosa und weit, und alle Tiere waren bereit für den neuen Tag."]);
  const stretchedBad = await run({ storyText: VERSE, contentLocale: "de-DE", pageTarget: { ...target, pages: 5 } }, [wasteful]);
  check(stretchedBad.calls.length === 1, "A stretch that has to part both pairs was sent back.");
  const needless = reply(["Der Mond schien hell,", "der Wind ging schnell.\n\nDie Katze lief fort,", "an einen stillen Ort.", "Da kam der Morgen, rosa und weit, und alle Tiere waren bereit für den neuen Tag."]);
  const stretchedFixed = await run({ storyText: VERSE, contentLocale: "de-DE", pageTarget: { ...target, pages: 4 } }, [needless, needless, needed]);
  check(stretchedFixed.calls.length === 3, `A stretch that parts both pairs when one would do wasn't re-cut: ${stretchedFixed.calls.length} calls.`);
  check(stretchedFixed.doc.spreads.filter((s) => s.text.includes("\n")).length >= 1 && stretchedFixed.doc.spreads.length === 4, "A re-cut stretch isn't the pages that part the least.");
  check(stretchedFixed.calls[0]!.system.includes("PAGE TURNS IN VERSE AND PATTERNS"), "The plan isn't told where a page turn may fall.");

  // A model that writes the line break as two characters still gives a line break.
  const escaped = reply(["Der Mond schien hell,\\nder Wind ging schnell.", "Die Katze lief fort,\\nan einen stillen Ort.", "Da kam der Morgen, rosa und weit, und alle Tiere waren bereit für den neuen Tag."]);
  const fixed = await run({ storyText: VERSE, contentLocale: "de-DE" }, [escaped]);
  check(fixed.calls.length === 1 && fixed.doc.spreads[0]!.text.includes("\n"), "A line break written as \\n is printed as two characters.");
}

{
  // A spread that would start on a right-hand page becomes a single page, with no page added.
  const misplaced = reply(PAGES, [{ kind: "spread" }]);
  const printable = await run({}, [misplaced, misplaced]);
  check(printable.doc.spreads.length === 3 && !printable.doc.spreads.some((s) => s.placeholder), "A blank page was added.");
  check(paginate(printable.doc).valid, "The plan can't be printed.");
}

{
  // Studio books keep their choice: the words may be tightened, and wordless pages may be planned.
  const studio = await run({ storyBrief: undefined, textHandling: "creative", pageTarget: { pages: 24, wordsPerPage: 20, case: "natural" } }, [reply(["Mia woke early.", "She looked out at the frost.", "Mom made cocoa."])]);
  check(studio.calls[0]!.temperature === 0.6, "A studio book isn't planned at the creative temperature.");
  check(studio.calls[0]!.system.includes("You may adapt and tighten"), "A studio book isn't told it may adapt.");
  check(studio.calls[0]!.system.includes("WORDLESS PAGES") && studio.calls[0]!.system.includes("at most 3"), "A studio book isn't told how many wordless pages it may have.");
  check(!studio.calls[0]!.system.includes("Plan the book to land between"), "The plan is given two page counts.");
  check(studio.doc.spreads[1]!.text === "She looked out at the frost.", "A studio plan's own words were replaced.");
}

{
  // The second reading: a sound plan costs one more call; a found problem is fixed once.
  const sound = await run({}, [reply(PAGES), { issues: [] }], CAST, true);
  check(sound.calls.length === 2 && sound.calls[1]!.system.includes("editor who reads"), "A sound plan isn't reviewed once.");
  check(sound.calls[1]!.user.includes("Page 2 (single)") && sound.calls[1]!.user.includes("Picture: Picture 2."), "The reviewer isn't given the page plan.");

  const issue = { issues: [{ page: 2, kind: "invented", problem: "A dragon is drawn.", fix: "Draw only the garden." }, { page: 9, kind: "age", problem: "No such page.", fix: "" }] };
  const fixed = await run({}, [reply(PAGES), issue, reply(PAGES, [{}, { illustration: "Only the garden." }])], CAST, true);
  check(fixed.calls.length === 3 && fixed.calls[2]!.user.includes("Page 2: A dragon is drawn."), "A found problem isn't sent back as one request.");
  check(!fixed.calls[2]!.user.includes("No such page"), "A problem on a page that doesn't exist is sent back.");
  check(fixed.doc.spreads[1]!.illustration === "Only the garden.", "The fixed picture brief isn't taken.");
  check(fixed.doc.spreads.map((s) => s.text).join("|") === PAGES.join("|"), "A review's fix changed the words.");

  // A fix that loses the words is never taken, and a reviewer that fails never fails the plan.
  const lost = await run({}, [reply(PAGES), issue, reply(["Mia woke up early.", "Something else.", "Mia's Mom made cocoa."])], CAST, true);
  check(lost.doc.spreads.map((s) => s.text).join("|") === PAGES.join("|"), "A review's fix that lost the words was kept.");
  const broken = await run({}, [reply(PAGES), {}], CAST, true);
  check(broken.calls.length === 2 && broken.doc.spreads.length === 3, "A failed review changed the plan.");

  // Never on a plan the reader's own request is changing, and never unless asked for.
  check((await run({}, [reply(PAGES)])).calls.length === 1, "A plan is reviewed without being asked.");
}

// --- Lines that belong together, found by a model ---------------------------------------------------------

/** Like `run`, but the ties call is answered by its own reply and asked for, whatever order the calls come in. */
async function runWithTies(
  config: Partial<BookConfig>,
  planReplies: unknown[],
  tiesReply: unknown,
  options: { findTies?: boolean; edit?: string } = {},
): Promise<{ doc: ScreenplayDoc; calls: (Call & { schema: string })[] }> {
  const calls: (Call & { schema: string })[] = [];
  const provider = openaiTextProvider as unknown as { generateStructured: (creds: unknown, req: { schemaName?: string; messages: { content: string }[]; temperature?: number }) => Promise<unknown> };
  const original = provider.generateStructured;
  let plans = 0;
  provider.generateStructured = async (_creds, req) => {
    const schema = req.schemaName ?? "";
    calls.push({ schema, system: req.messages[0]!.content, user: req.messages[1]!.content, temperature: req.temperature });
    if (schema === "screenplayTies") {
      if (tiesReply instanceof Error) throw tiesReply;
      return JSON.parse(JSON.stringify(tiesReply));
    }
    const next = planReplies[Math.min(plans, planReplies.length - 1)];
    plans += 1;
    return JSON.parse(JSON.stringify(next));
  };
  try {
    const doc = await generateScreenplay({
      config: { ...createDefaultConfig("en-US"), textModel: { provider: "openai", id: "stub" }, storyBrief: createDefaultStoryBrief("guided"), storyText: STORY, ...config },
      anchors: CAST,
      creds: { apiKey: "stub" },
      model: "stub",
      findTies: options.findTies ?? true,
      ...(options.edit ? { edit: options.edit, previous: plan(PAGES) } : {}),
    });
    return { doc, calls };
  } finally {
    provider.generateStructured = original;
  }
}

{
  // Two sentences that rhyme, in one paragraph: nothing in the layout says they belong together.
  const TOLD = "The fox met a crow.\n\nThe crow said hello, you know. The fox said bye, oh my.\n\nThey both went home.";
  // Three pages for four sentences: one of the two merges is free, and only one of them parts the rhyme.
  const apart = ["The fox met a crow.\n\nThe crow said hello, you know.", "The fox said bye, oh my.", "They both went home."];
  const together = ["The fox met a crow.", "The crow said hello, you know. The fox said bye, oh my.", "They both went home."];
  const tied = { ties: [{ a: 2, b: 3, kind: "rhyme" }] };

  const blind = await runWithTies({ storyText: TOLD }, [reply(apart)], { ties: [] });
  check(blind.calls.length === 2 && blind.calls.filter((c) => c.schema === "screenplayTies").length === 1, "The ties aren't asked for once, next to the plan.");
  check(blind.doc.spreads.length === 3 && blind.doc.spreads[1]!.text === "The fox said bye, oh my.", "A plan with no ties known was sent back.");

  const seen = await runWithTies({ storyText: TOLD }, [reply(apart), reply(together)], tied);
  check(seen.calls.length === 3, `A rhyme parted in prose wasn't sent back once: ${seen.calls.length} calls.`);
  check(seen.doc.spreads.length === 3 && seen.doc.spreads[1]!.text.includes("you know. The fox said bye"), "The rhyming sentences were not kept on one page.");
  const repair = seen.calls.find((c) => c.schema !== "screenplayTies" && c.user.includes("REVISION REQUEST"));
  check(Boolean(repair?.user.includes("a rhyming pair")), "The repair doesn't say what belongs together.");
  const tiesCall = seen.calls.find((c) => c.schema === "screenplayTies")!;
  check(tiesCall.user.includes("2. The crow said hello, you know.") && tiesCall.user.includes("3. The fox said bye, oh my.") && tiesCall.temperature === 0, "The ties call isn't given the story's sentences numbered, or isn't made at a steady temperature.");
  check(!tiesCall.user.includes("ANCHORS") && !tiesCall.system.includes("illustration"), "The ties call is given the page plan's prompt.");

  // When the model keeps parting the rhyme, the pages are cut in code.
  const stuck = await runWithTies({ storyText: TOLD }, [reply(apart), reply(apart), reply(together)], tied);
  check(stuck.calls.length === 4 && stuck.doc.spreads.some((s) => s.text.includes("you know. The fox said bye")), `A rhyme the model keeps parting wasn't re-cut: ${stuck.calls.length} calls.`);

  // The ties are an extra: a call that fails, answers nonsense, or isn't made never costs the plan anything.
  const failed = await runWithTies({ storyText: TOLD }, [reply(apart)], new Error("down"));
  check(failed.doc.spreads.length === 3 && failed.calls.filter((c) => c.schema !== "screenplayTies").length === 1, "A failed ties call changed the plan or its repair.");
  const nonsense = await runWithTies({ storyText: TOLD }, [reply(apart)], { ties: [{ a: 9, b: 1, kind: "rhyme" }, { a: "x" }] });
  check(nonsense.doc.spreads.length === 3 && nonsense.calls.length === 2, "A nonsense reply from the ties call changed the plan.");
  const off = await runWithTies({ storyText: TOLD }, [reply(apart)], tied, { findTies: false });
  check(off.calls.length === 1 && off.calls[0]!.schema === "screenplay", "The ties are asked for when they weren't wanted.");
  const edited = await runWithTies({ storyText: TOLD }, [reply(apart)], tied, { edit: "Make page 2 calmer." });
  check(edited.calls.every((c) => c.schema !== "screenplayTies"), "The ties are asked for on a revision.");
  const studio = await runWithTies({ storyBrief: undefined, textHandling: "creative", storyText: TOLD }, [reply(apart)], tied);
  check(studio.calls.every((c) => c.schema !== "screenplayTies"), "The ties are asked for when the words may be changed.");
  const prose = await runWithTies({ storyText: "Mia woke up." }, [reply(["Mia woke up."])], tied);
  check(prose.calls.every((c) => c.schema !== "screenplayTies"), "The ties are asked for a story of one sentence.");
}

// --- What the illustrator is told ------------------------------------------------------------------------

{
  const config = { ...createDefaultConfig("en-US"), ageRangeId: "3-5" };
  const spread = {
    id: "p1",
    kind: "single" as const,
    text: "Mia looked out of the window.",
    illustration: "Mia at the window.",
    layoutNote: "",
    anchorIds: [MIA.id],
    continuity: "The kitchen, early morning, frost outside.",
    wardrobe: [{ anchorId: MIA.id, outfit: "blue pyjamas with stars" }, { anchorId: "nobody", outfit: "a crown" }],
  };
  const prompt = buildIllustrationPrompt({ spread, config, referencedAnchors: [MIA], artDirection: "Soft winter light." });
  check(prompt.includes("Mia looked out of the window.") && prompt.includes("Never write these words"), "The illustrator isn't given the page's words, or isn't told not to print them.");
  check(prompt.includes("The kitchen, early morning, frost outside."), "The illustrator isn't given the page's setting and time.");
  check(prompt.includes("Mia wears blue pyjamas with stars") && !prompt.includes("a crown"), "The outfit change isn't given, or one for someone not on the page is.");
  check(prompt.includes("Soft winter light."), "The illustrator isn't given the book's art direction.");
  check(prompt.includes("Nothing in the picture may show or suggest"), "The age band's limits don't reach the picture.");

  const cover = buildIllustrationPrompt({ spread, config, referencedAnchors: [MIA], isCover: true, artDirection: "Soft winter light." });
  check(!cover.includes("Never write these words") && !cover.includes("Mia wears"), "A cover is given a page's words or outfit.");
  const kept = buildIllustrationPrompt({ spread, config, referencedAnchors: [MIA], hasCompositionRef: true, edit: "Make it night." });
  check(!kept.includes("Never write these words"), "A picture that keeps its composition is given the page's words.");
}

// --- A character drawn from their own picture ---------------------------------------------------------------

{
  const INVENTED = "A toddler girl with curly dark-brown hair in two puffy side buns, a peach t-shirt under teal overalls and navy sneakers.";
  const AMIRA = anchor("Amira", "character", { castId: "cast-amira", description: INVENTED, ageYears: 2 });
  const PAPA = anchor("Papa", "character", { castId: "cast-papa", description: "An adult man in an olive-green henley and tan khakis." });

  // The page plan is told who they are, not a look it would copy into every brief.
  const planned = await run({}, [reply(PAGES)], [AMIRA, PAPA, TEDDY]);
  const planPrompt = `${planned.calls[0]!.system}\n${planned.calls[0]!.user}`;
  check(!planPrompt.includes("side buns") && !planPrompt.includes("olive-green"), "The page plan is given an invented look for someone drawn from their picture.");
  check(planPrompt.includes("Amira [character]: 2 years old; drawn from their own picture."), "The page plan isn't told who is drawn from their picture.");
  check(/Never describe their hair, face, skin, eyes, body or clothes/.test(planPrompt), "The page plan isn't told to leave pictured looks out of its briefs.");
  const plain = await run({}, [reply(PAGES)]);
  check(!/DRAWN FROM THEIR OWN PICTURE/.test(plain.calls[0]!.system), "A book with no pictured characters is given the pictured rule.");

  // A brief planned before the portraits still spells looks out; the page prompt drops them.
  const config = { ...createDefaultConfig("en-US"), ageRangeId: "3-5" };
  const spread = {
    id: "p1",
    kind: "single" as const,
    text: "Amira waved.",
    illustration: "Amira (curly side buns, peach shirt, teal overall romper) waves while Papa's (olive-green henley, tan khakis) hand holds a suitcase.",
    layoutNote: "",
    anchorIds: [AMIRA.id, PAPA.id],
    wardrobe: [
      { anchorId: AMIRA.id, outfit: "peach t-shirt under teal overalls, navy sneakers" },
      { anchorId: PAPA.id, outfit: "striped pyjamas" },
    ],
  };
  const prompt = buildIllustrationPrompt({ spread, config, referencedAnchors: [AMIRA, PAPA] });
  check(prompt.includes("Amira waves while Papa's hand holds a suitcase."), "A look in brackets after a referenced character's name reaches the page prompt.");
  check(!prompt.includes("side buns") && !prompt.includes("henley"), "A pictured character's invented look reaches the page prompt.");
  check(!prompt.includes("Amira wears") && prompt.includes("Papa wears striped pyjamas"), "A wardrobe entry that repeats the invented outfit is kept, or a real change is lost.");
  check(
    prompt.indexOf("Keep these characters looking exactly like their provided reference images") < prompt.indexOf("Amira waves"),
    "The reference images are named after the brief, so the brief's words outrank them.",
  );
  const described = buildIllustrationPrompt({ spread, config, referencedAnchors: [PAPA], describedAnchors: [AMIRA] });
  check(described.includes("Amira (curly side buns"), "A character with no reference on the page lost the only look the page has for them.");
}

// --- A page without words ----------------------------------------------------------------------------------

{
  const project = { id: "x", config: createDefaultConfig("en-US") } as unknown as Project;
  for (const side of ["left", "right", "spread"] as const) {
    const withWords = planPageLayout(project, { side, textLength: 40 });
    const without = planPageLayout(project, { side, textLength: 0, wordless: true });
    check(withWords.slots.some((s) => s.role === "text"), `A page with words has no text slot on the ${side}.`);
    check(!without.slots.some((s) => s.role === "text"), `A wordless page keeps a text slot on the ${side}.`);
    check(without.mode === "full-bleed" && without.artRect.w === 1 && without.artRect.h === 1, `A wordless page's picture doesn't fill the ${side}.`);
    check(!without.slots.some(slotWantsCalmBand), `A wordless page keeps a calm band on the ${side}.`);
  }
  const cover = planPageLayout(project, { side: "right", isCover: true, wordless: true });
  check(cover.layoutId === planPageLayout(project, { side: "right", isCover: true }).layoutId, "A cover is planned as a wordless page.");
}

// --- The cast the pictures are drawn from -------------------------------------------------------------------

{
  const config: BookConfig = {
    ...createDefaultConfig("en-US"),
    storyBrief: { ...createDefaultStoryBrief("guided"), cast: [{ id: "cast-1", name: "Mia", kind: "child" }, { id: "cast-2", name: "Opa", kind: "adult" }] as never },
  };
  const linked = linkAnchorsToCast(
    [anchor("Mia"), anchor("Grandpa", "character", { aliasNames: ["Opa"] }), anchor("Opa", "character", { castId: "cast-1" }), anchor("Garden", "place")],
    config,
  );
  check(linked[0]!.castId === "cast-1", "A character with the cast member's name isn't linked.");
  check(linked[1]!.castId === "cast-2", "A character is not linked by an alias.");
  check(linked[2]!.castId === "cast-1", "A link already made is replaced by the name.");
  check(linked[3]!.castId === undefined, "A place is linked to a person.");
  check(linkAnchorsToCast([anchor("Mia")], createDefaultConfig("en-US"))[0]!.castId === undefined, "A book with no cast links someone.");
}

{
  const own = pagePlanInput({ ...createDefaultConfig("en-US"), storyBrief: createDefaultStoryBrief("guided"), storyText: STORY });
  check(own.exact && own.config.textHandling === "exact", "A story the parent approved in the chat may be reworded.");
  check(!pagePlanInput({ ...createDefaultConfig("en-US"), storyText: STORY }).exact, "A book made without a brief is held to the exact words.");
}


// --- Who the picture holds: named in the words is not the same as drawn --------------------------------

{
  // "Mia's Mom made cocoa." names Mom, so the plan would put her on the page. Here the plan
  // says she is off the picture (as it does for "Is Cat in the basket?"), and that holds.
  const off = await run({}, [
    reply(PAGES, [{}, {}, { illustration: "A steaming pot on the stove.", anchors: ["Mia"], offstage: ["Mia's Mom"] }]),
  ]);
  const page = off.doc.spreads[2]!;
  check(!page.anchorIds.includes(MOM.id), "Someone the plan keeps off the picture is put back because the words name them.");
  check(page.offstageIds?.join() === MOM.id, "Who is off the picture isn't kept.");
  check(page.anchorNames?.length === page.anchorIds.length, "The names beside the ids no longer match them.");

  const both = await run({}, [reply(PAGES, [{}, {}, { anchors: ["Mia", "Mia's Mom"], offstage: ["Mia's Mom"] }])]);
  check(!both.doc.spreads[2]!.anchorIds.includes(MOM.id), "Someone listed both in the picture and off it is drawn.");

  const clue = await run({}, [
    reply(PAGES, [{}, { anchors: ["Mia"], hints: [{ anchor: "Teddy", hint: "only one ear shows behind the curtain" }] }]),
  ]);
  const hinted = clue.doc.spreads[1]!;
  check(hinted.anchorIds.includes(TEDDY.id), "Someone shown only in part isn't drawn from their reference.");
  check(hinted.hints?.[0]?.anchorId === TEDDY.id && /one ear/.test(hinted.hints[0].hint), "Which part shows isn't kept.");

  const clueAndOff = await run({}, [reply(PAGES, [{}, { hints: [{ anchor: "Teddy", hint: "an ear" }], offstage: ["Teddy"] }])]);
  check(clueAndOff.doc.spreads[1]!.anchorIds.includes(TEDDY.id) && !clueAndOff.doc.spreads[1]!.offstageIds, "A clue doesn't win over off the picture.");

  const plain = await run({}, [reply(PAGES)]);
  check(plain.doc.spreads.every((s) => !s.offstageIds && !s.hints), "A plan with nobody off the picture stores empty lists.");
  check(/WHO IS IN THE PICTURE/.test(plain.calls[0]!.system), "The plan isn't told who the words name without showing.");
}

{
  const doc = plan(["Is Mia in the box?"], [{ anchorIds: [], anchorNames: [], offstageIds: [MIA.id], illustration: "A cardboard box." }]);
  const done = completeScreenplayCast(doc, CAST, ["Mia"]);
  check(!done.spreads[0]!.anchorIds.includes(MIA.id), "Completing the cast draws someone the words only ask about.");

  const named = plan(["Is Mia in the box?"], [{ anchorIds: [], anchorNames: [], offstageIds: [MIA.id], illustration: "Mom looks in the box for Mia." }]);
  const found = inspect(named).problems.find((p) => p.code === "offstage-named");
  check(found?.page === 1, "A brief that names someone kept off the picture isn't reported.");
  check(!inspect(doc).problems.some((p) => p.code === "offstage-named"), "A brief that leaves them out is reported.");
}

{
  const config = createDefaultConfig("en-US");
  const searching = {
    id: "p",
    kind: "single" as const,
    text: "Is Mia in the box? Peek-a-boo!",
    illustration: "Mom lifts the lid of a cardboard box.",
    layoutNote: "",
    anchorIds: [MOM.id],
    offstageIds: [MIA.id],
  };
  const prompt = buildIllustrationPrompt({ spread: searching, config, referencedAnchors: [MOM] });
  check(!/\bMia\b/.test(prompt.replace(/Mia's Mom/g, "")), "The picture prompt names someone the page keeps off the picture.");
  check(/Nobody else is in this picture/.test(prompt), "The picture isn't told that nobody else hides in it.");

  const withClue = buildIllustrationPrompt({
    spread: { ...searching, anchorIds: [MOM.id, MIA.id], offstageIds: undefined, hints: [{ anchorId: MIA.id, hint: "only her red boot shows" }] },
    config,
    referencedAnchors: [MOM, MIA],
  });
  check(/Shown only in part on this page: Mia: only her red boot shows/.test(withClue), "The picture isn't told which part of someone shows.");
  check(/Is Mia in the box/.test(withClue), "A page with nobody off the picture loses its words.");

  // The planned camera reaches the illustrator on a fresh page only.
  const shotPage = { ...searching, offstageIds: undefined, shot: { size: "wide" as const, angle: "low" as const } };
  const shotPrompt = buildIllustrationPrompt({ spread: shotPage, config, referencedAnchors: [MOM] });
  check(/Camera for this picture: a wide shot .* from low down, looking up/.test(shotPrompt), "The planned camera doesn't reach the illustrator.");
  check(!/Camera for this picture/.test(buildIllustrationPrompt({ spread: searching, config, referencedAnchors: [MOM] })), "A page with no planned camera is given one.");
  check(!/Camera for this picture/.test(buildIllustrationPrompt({ spread: shotPage, config, referencedAnchors: [MOM], hasCompositionRef: true })), "An edit that keeps a picture's composition is given a new camera.");

  // The camera faces one side of a set, named only for a place whose sheet draws that side.
  const room = { ...MOM, id: "room", name: "The Kitchen", type: "place" as const, description: "A yellow kitchen. Layout: from the main view, left to right: the stove, the table, the window." };
  const facing = { ...shotPage, view: "right" as const };
  const withView = buildIllustrationPrompt({ spread: facing, config, referencedAnchors: [MOM, room], setViewPlaces: [room] });
  check(/In The Kitchen, this page is in the right part of its main view \(the CLOSER, RIGHT cell\)/.test(withView), "The page's view of its set doesn't reach the illustrator.");
  check(/do not copy the cell's framing/.test(withView) && !/as the matching cell of its reference sheet shows it/.test(withView), "A page is still told to copy its set's sheet cell, framing and all.");
  // The camera is read beside the brief, before the reference rules, and the sheets fix looks, not poses.
  check(withView.indexOf("Camera for this picture") < withView.indexOf("The reference images are provided"), "The camera is buried after the reference rules.");
  check(/Never copy a reference sheet's poses/.test(withView), "A fresh page isn't told to stage itself rather than copy the sheets.");
  const closeUp = buildIllustrationPrompt({ spread: { ...shotPage, shot: { size: "close" as const, angle: "eye" as const } }, config, referencedAnchors: [MOM] });
  check(/legs and feet out of the picture/.test(closeUp), "A close shot doesn't say what is out of the frame.");
  const board = { ...MOM, id: "board", name: "The Rug", type: "object" as const, description: "A round blue rug." };
  check(/never a loose thing lying about/.test(buildIllustrationPrompt({ spread: shotPage, config, referencedAnchors: [MOM, board] })), "An object isn't told to sit in its scene.");
  check(!/never a loose thing lying about/.test(shotPrompt), "A page with no object is told about objects.");
  check(/left to right: the stove, the table, the window\. A close or detail shot shows a part of that same row/.test(withView), "The place's left-to-right row doesn't reach the illustrator.");
  check(placeLayoutText("A garden. LAYOUT: the gate, the tree.") === "the gate, the tree." && placeLayoutText("A garden with a tree.") === "", "A place's layout isn't read from its description.");
  const oldRoom = { ...room, description: "A kitchen with a stove." };
  const noRow = buildIllustrationPrompt({ spread: facing, config, referencedAnchors: [MOM, oldRoom], setViewPlaces: [oldRoom] });
  check(/In The Kitchen, this page is in/.test(noRow) && !/left to right:/.test(noRow), "A place with no layout gets an empty row.");
  check(/never mirror it or move its furniture/.test(withView), "A page with a place isn't told to keep its left and right.");
  check(!/In The Kitchen, this page is in/.test(buildIllustrationPrompt({ spread: facing, config, referencedAnchors: [MOM, room] })), "A place whose sheet has no set views is asked for one.");
  check(!/In The Kitchen, this page is in/.test(buildIllustrationPrompt({ spread: facing, config, referencedAnchors: [MOM, room], setViewPlaces: [room], hasCompositionRef: true })), "An edit is asked to turn the camera.");
  // Covers are drawn through the same template; the page-only staging blocks
  // must stay off them even when the cover spread carries a shot, objects and a set view.
  const coverPrompt = buildIllustrationPrompt({ spread: { ...facing, id: "cover-front" }, config, referencedAnchors: [MOM, room, board], setViewPlaces: [room], isCover: true });
  for (const [block, text] of [
    ["camera", /Camera for this picture/],
    ["freshStaging", /Stage this moment fresh/],
    ["objectsInScene", /never a loose thing lying about/],
    ["setViewPart", /this page is in the right part/],
    ["styleNotFraming", /It does not decide this page's framing/],
  ] as const) {
    check(!text.test(coverPrompt), `A cover is given the page-only "${block}" block.`);
  }
  const placeSpec = sheetSpecFor({ type: "place" });
  check(placeSpec.views.length === SET_VIEWS.length && /MAIN VIEW/.test(placeSpec.views[0]!) && /CLOSER, LEFT/.test(placeSpec.views[1]!) && /CLOSER, RIGHT/.test(placeSpec.views[2]!) && /FROM ABOVE/.test(placeSpec.views[3]!), "A place sheet's cells aren't the set views, in order.");
  check(!placeSpec.views.some((v) => /reverse|exterior|entrance/i.test(v)), "A place sheet still asks for a view its layout doesn't have.");
  check(layoutOf(placeSpec).setViews === true && layoutOf(sheetSpecFor({ type: "object" })).setViews === undefined, "Only a place sheet records the set views.");

  // The side story reaches the illustrator with its one look, only where the page has a step of it.
  const sideLook = "a tiny grey mouse with a red scarf";
  const withSide = buildIllustrationPrompt({ spread: { ...shotPage, sideStep: "the mouse peeks out of a slipper" }, config, referencedAnchors: [MOM], sideLook });
  check(withSide.includes(sideLook) && withSide.includes("the mouse peeks out of a slipper"), "The side story doesn't reach the illustrator.");
  check(!buildIllustrationPrompt({ spread: shotPage, config, referencedAnchors: [MOM], sideLook }).includes(sideLook), "A page without a side step is told to draw the side story.");
  check(!buildIllustrationPrompt({ spread: { ...shotPage, sideStep: "the mouse naps" }, config, referencedAnchors: [MOM], sideLook, hasCompositionRef: true }).includes(sideLook), "An edit is told to add the side story.");

  const noted = buildIllustrationPrompt({
    spread: { ...searching, continuity: "The kitchen, morning. Mom has lost Mia." },
    config,
    referencedAnchors: [MOM],
    offstageAnchors: [MIA],
    artDirection: "Warm morning light. Mia's yellow coat returns on every page.",
  });
  check(!/\bMia\b/.test(noted.replace(/Mia's Mom/g, "")), "A book-wide or page note still names someone kept off the picture.");
  check(/Warm morning light/.test(noted) && /The kitchen, morning/.test(noted), "Notes lose sentences that name nobody off the picture.");
  const briefNames = buildIllustrationPrompt({
    spread: { ...searching, illustration: "Mom lifts the lid of a cardboard box. Mia giggles inside it." },
    config,
    referencedAnchors: [MOM],
    offstageAnchors: [MIA],
  });
  check(!/Mia giggles/.test(briefNames) && /Mom lifts the lid/.test(briefNames), "A brief sentence naming someone kept off the picture reaches the illustrator.");
  check(withoutSentencesNaming("Soft light. Cat naps; the yarn rolls.", ["cat"]) === "Soft light. the yarn rolls.", "A clause naming someone isn't the only part taken out.");
  check(withoutSentencesNaming("A catalogue on the table.", ["cat"]) === "A catalogue on the table.", "Part of a word counts as a name.");
}

{
  const page = { anchorIds: [MOM.id, TEDDY.id], offstageIds: [MIA.id], hints: [{ anchorId: TEDDY.id, hint: "an ear" }] };
  const added = withCastListing(page, [MOM.id, TEDDY.id, MIA.id]);
  check(added.anchorIds.includes(MIA.id) && !added.offstageIds, "Someone put on the page by hand stays off the picture.");
  check(added.hints?.[0]?.anchorId === TEDDY.id, "A clue for someone still on the page is lost.");
  const dropped = withCastListing(page, [MOM.id]);
  check(!dropped.hints && dropped.offstageIds?.join() === MIA.id, "A clue outlives the person it shows.");
}

{
  // One optional field anywhere turns strict structured output off for the whole plan,
  // and an unstrict answer comes back in the wrong shape now and then.
  check(toOpenAISchema(screenplaySchema)?.strict === true, "The plan's schema is not strict on OpenAI: a field is optional instead of nullable.");
  check(toOpenAISchema(screenplayPagesSchema)?.strict === true, "The re-cut pages' schema is not strict on OpenAI.");
}

// A re-cut keeps a planned page only where its words are exactly the same:
// a picture never lands on words it was not drawn for.
{
  const page = (text: string, wordless = false) => ({ text, wordless, illustration: text.toUpperCase() });
  const planned = [page("One fish."), page("", true), page("Two fish.\nRed fish."), page("Blue fish.")];
  const kept = keptPages(planned, ["One fish.", "Two fish. Red fish.", "Blue fish.", "Old fish."]);
  check(kept[0]?.illustration === "ONE FISH.", "A page with the same words did not keep its picture.");
  check(kept[1]?.illustration === "TWO FISH.\nRED FISH.", "A page whose words differ only in line breaks did not keep its picture.");
  check(kept[2]?.illustration === "BLUE FISH." && kept[3] === null, "A new page was given a picture drawn for other words.");
  const moved = keptPages(planned, ["One fish. Two fish.", "Red fish. Blue fish."]);
  check(moved.every((k) => k === null), "A page whose words moved kept a picture.");
  const twice = keptPages([page("Again."), page("Again.")], ["Again.", "Again.", "Again."]);
  check(twice[0] !== null && twice[1] !== null && twice[0] !== twice[1] && twice[2] === null, "One planned page was kept for two pages.");
  const order = keptPages([page("A."), page("B.")], ["B.", "A."]);
  check(order[0]?.illustration === "B." && order[1] === null, "Kept pages were taken out of order.");
}

{
  // Lead pages: one page per place is drawn first, and the place's other pages take it as a reference.
  const config = createDefaultConfig();
  const sheet = (setViews: boolean) =>
    createVersionTree({ blobId: "sheet", mimeType: "image/png", layout: { columns: 2, rows: 2, width: 1536, height: 1024, bodyCell: 0, ...(setViews ? { setViews: true } : {}) } } as never, { id: "sheet-1" });
  const place = (id: string, setViews = true) =>
    ({ id, name: id, type: "place", description: "", versions: sheet(setViews) }) as unknown as Anchor;
  const page = (id: string, at: string, extra: object = {}) =>
    ({ id, kind: "single", text: "Words.", illustration: "A picture.", layoutNote: "", anchorIds: [at], ...extra });
  const book = (anchors: Anchor[], spreads: object[], illustrations: object = {}) =>
    ({ id: "p", title: "", config, anchors, screenplay: createVersionTree({ notes: "", spreads } as never), illustrations }) as unknown as Project;
  const wide = { shot: { size: "wide", angle: "eye" } };
  const spreads = [
    page("a", "room", { view: "left", ...wide }),
    page("b", "room", { view: "main", ...wide }),
    page("c", "room", { view: "right", ...wide }),
    page("d", "yard", { view: "main", ...wide }),
    page("e", "yard", { view: "left", ...wide }),
  ];
  const all = ["a", "b", "c", "d", "e"];
  const two = [place("room"), place("yard")];
  const plan = planLeadPages(book(two, spreads), all);
  check(plan.get("a")?.leadId === "b" && plan.get("c")?.leadId === "b" && !plan.has("b"), "The page that shows a place best doesn't lead it.");
  check(plan.get("e")?.leadId === "d" && !plan.has("d"), "A second place doesn't get its own lead.");
  const nearer = spreads.map((s) => (s.id === "a" ? { ...s, shot: { size: "close", angle: "eye" } } : s.id === "c" ? { ...s, shot: { size: "medium", angle: "eye" } } : s));
  check([...planLeadPages(book(two, nearer), all).keys()].join() === "e", "A close or medium page is sent a lead, whose framing it would copy.");
  check([...plan.values()].every((l) => l.waits && !plan.has(l.leadId)), "A lead waits for another page.");
  check(planLeadPages(book([place("room", false)], spreads.slice(0, 3)), all).size === 0, "A book made before the set views is drawn differently.");
  check(planLeadPages(book([place("room", false)], spreads.slice(0, 3)), all, new Set(["room"])).get("a")?.leadId === "b", "A sheet drawn in the same run doesn't give its pages a lead.");

  const drawn = (versionId: string, key = artStyleKey(config.artStyle)) =>
    ({ c: createVersionTree({ blobId: "c", mimeType: "image/png", references: [{ anchorId: "room", versionId }], artStyleKey: key } as never) });
  const standing = planLeadPages(book(two, spreads, drawn("sheet-1")), ["a"]).get("a");
  check(standing?.leadId === "c" && standing.waits === false, "A page already drawn in the place doesn't lead, or is waited for.");
  check(!planLeadPages(book(two, spreads, drawn("old-sheet")), ["a"]).has("a"), "A page drawn from an older sheet leads.");
  check(!planLeadPages(book(two, spreads, drawn("sheet-1", "another look")), ["a"]).has("a"), "A page in another art style leads.");
  check(!planLeadPages(book(two, spreads, drawn("sheet-1")), ["a"], new Set(["room"])).has("a"), "A page from before the sheet's redraw leads.");
  check(planLeadPages(book(two, spreads, drawn("sheet-1")), all).get("c")?.leadId === "b", "A page that is itself redrawn leads with its old picture.");

  // The side check.
  const t = (name: string, reference: number | null, onPage: number | null) => ({ name, reference, page: onPage });
  check(swappedPairs([t("armchair", 0.4, 0.4), t("window", 0.8, 0.15)]).map((x) => `${x.left}<${x.right}`).join() === "armchair<window", "A window that changed sides isn't found.");
  check(swappedPairs([t("armchair", 0.355, 0.263), t("window", 0.64, 0.205)]).length === 1, "A mirrored page whose things overlap isn't found.");
  check(swappedPairs([t("armchair", 0.2, 0.5), t("window", 0.6, 0.9)]).length === 0, "A closer view of a place counts as turned around.");
  check(swappedPairs([t("armchair", 0.5, 0.5), t("window", 0.55, 0.3)]).length === 0, "Two things in front of each other count as turned around.");
  check(swappedPairs([t("armchair", 0.2, null), t("window", 0.6, 0.1)]).length === 0, "A thing the page doesn't show counts as turned around.");
  check(/In the room, the armchair stands to the LEFT of the window/.test(sidesNote("the room", [{ left: "armchair", right: "window" }])), "The redraw isn't told which side things belong on.");

  const spread = { ...page("a", "room"), view: "main" as const } as never;
  const withLead = buildIllustrationPrompt({ spread, config, referencedAnchors: [two[0]!], placePageNames: ["room"] });
  check(/\(1\) room, \(2\) another page of this book in room/.test(withLead) && /Do NOT copy its characters/.test(withLead), "The lead page isn't explained to the illustrator.");
  check(!/another page of this book/.test(buildIllustrationPrompt({ spread, config, referencedAnchors: [two[0]!] })), "A page without a lead is told about one.");
}

console.log(`Screenplay invariants passed (${passed} checks).`);
