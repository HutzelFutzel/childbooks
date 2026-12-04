/**
 * The card on screen stays until it is answered (`core/guide/cardDeck.ts`).
 *
 * Walks long random runs of what happens around a card: questions that open
 * ahead of it or behind it, a reading, a plan or a portrait that finishes, a
 * question that leaves the list without an answer (for a moment or for good),
 * data that changes under the card, replies to the reader, failures, a person
 * removed from the book, and the reader answering. After every step the card
 * that was on screen must still be there unless the reader answered it, its
 * question stayed done past the grace with nobody on the card, or the person
 * it is about is gone.
 */
import {
  CARD_GRACE_MS,
  EMPTY_DECK,
  cardId,
  pickCards,
  placeCard,
  type CardDeck,
} from "../books-frontend/src/core/guide/cardDeck";
import { ATTENTION_WELLS } from "../books-frontend/src/core/guide/conversation";
import { withBookSetup } from "../books-frontend/src/core/guide/bookSetup";
import {
  canPutOff,
  stillPutOff,
  orderForFocus,
  questionTopic,
  readerFocus,
  waitsForReader,
  type ReaderFocus,
} from "../books-frontend/src/core/guide/questionFocus";
import type { CheckResult } from "./guide-agent-invariants";

const failures: string[] = [];
const notes: string[] = [];
const report: string[] = [];
let cases = 0;

function check(ok: boolean, message: string): void {
  cases += 1;
  if (!ok && failures.length < 40) failures.push(`cards: ${message}`);
}

interface Card {
  kind: string;
  castId?: string;
  stale?: boolean;
  names?: string[];
  castIds?: string[];
}

/** A tiny deterministic random source, so a failing run can be replayed. */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const STEPS: Card[] = [
  { kind: "formatChoice" },
  { kind: "layoutChoice" },
  { kind: "coverWords" },
  { kind: "audienceConfirm" },
  { kind: "castAges" },
  { kind: "pictureNotes" },
  { kind: "castLooks", castId: "arthur" },
  { kind: "castLooks", castId: "amanda" },
  { kind: "styleChoice" },
  { kind: "portraits", castIds: ["a", "b", "c"], names: ["Arthur", "Amanda", "Mom"] },
  { kind: "drawBook" },
];
const URGENT: Card[] = [{ kind: "castFix" }, { kind: "bookUpdate" }, { kind: "storyRetry" }];
const REPLIES: Card[] = [{ kind: "redraw" }, { kind: "whichName" }, { kind: "manuscriptChoice" }, { kind: "extractionRetry" }];

const presentIn =
  (removed: ReadonlySet<string>) =>
  (card: Card): boolean =>
    !(card.castId && removed.has(card.castId));

// --- Random runs ---------------------------------------------------------------------------------

let replaced = 0;
let kept = 0;
let keptStale = 0;
let answered = 0;
for (let seed = 1; seed <= 400; seed += 1) {
  const random = rng(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  let pool: Card[] = STEPS.filter(() => random() < 0.5);
  let reply: Card | null = null;
  let deck: CardDeck = EMPTY_DECK;
  let lastLook: { id: string; well: Card } | null = null;
  let now = 1_000;
  let actedAt = -1;
  let left: Card | null = null;
  let holding = false;
  // Where the reader is: sometimes busy in the story or with one person, so other questions wait.
  let focus: ReaderFocus = { topic: null, busy: false };
  let goneSince: number | null = null;
  const removed = new Set<string>();

  for (let tick = 0; tick < 120; tick += 1) {
    const before = deck.shown;
    const placedAt = deck.since;
    now += Math.floor(random() * 400) + 20;
    // The reader moves onto the card (typing in it) and away again.
    if (random() < 0.2) holding = !holding;
    if (random() < 0.15) {
      focus = pick<ReaderFocus>([
        { topic: null, busy: false },
        { topic: "story", busy: true },
        { topic: "people", busy: true },
        { topic: "shape", busy: false },
        { topic: null, busy: true },
      ]);
    }
    const roll = random();
    let answer = false;
    let personGone = false;
    let returned = false;
    if (left && random() < 0.3) {
      if (!pool.some((item) => cardId(item) === cardId(left!))) pool = [left, ...pool];
      left = null;
      returned = true;
    }
    if (roll < 0.18) {
      // A question opens: often ahead of the one on screen.
      const next = pick(STEPS);
      if (!pool.some((item) => cardId(item) === cardId(next)) && presentIn(removed)(next)) {
        const at = random() < 0.6 ? 0 : Math.floor(random() * (pool.length + 1));
        pool = [...pool.slice(0, at), next, ...pool.slice(at)];
      }
    } else if (roll < 0.26) {
      // A failure or blocker opens ahead of everything.
      const next = pick(URGENT);
      if (!pool.some((item) => item.kind === next.kind)) pool = [next, ...pool];
    } else if (roll < 0.36 && before && !returned) {
      // The question on screen leaves the list without an answer: a plan lands,
      // two saves cross. Sometimes it comes back, sometimes not.
      const card = pool.find((item) => cardId(item) === before);
      if (card) {
        pool = pool.filter((item) => item !== card);
        if (random() < 0.5) left = card;
      }
    } else if (roll < 0.46 && before) {
      // What the card shows changes underneath it.
      pool = pool.map((item) =>
        cardId(item) === before && item.castIds ? { ...item, castIds: item.castIds.slice(1), names: item.names?.slice(1) } : item,
      );
    } else if (roll < 0.56) {
      reply = random() < 0.5 ? pick(REPLIES) : null;
    } else if (roll < 0.66 && before) {
      // The reader answers the card on screen.
      pool = pool.filter((item) => cardId(item) !== before);
      if (left && cardId(left) === before) left = null;
      actedAt = now;
      answer = true;
    } else if (roll < 0.69 && before?.startsWith("castLooks:")) {
      // The person the card is about is taken out of the book.
      const id = before.slice("castLooks:".length);
      removed.add(id);
      pool = pool.filter((item) => item.castId !== id);
      if (left?.castId === id) left = null;
      personGone = true;
    } else if (roll < 0.75) {
      // Something behind the card goes away.
      const behind = pool.filter((item) => cardId(item) !== before);
      if (behind.length > 0) {
        const gone = pick(behind);
        pool = pool.filter((item) => item !== gone);
      }
    }

    const stillOpen = before !== null && pool.some((item) => cardId(item) === before);
    goneSince = before && !stillOpen ? (goneSince ?? now) : null;

    const picked = pickCards({
      deck,
      pool,
      reply,
      now,
      acted: deck.shown !== null && actedAt > deck.since,
      holding,
      lastLook,
      present: presentIn(removed),
      urgent: ATTENTION_WELLS,
      waits: (card) => waitsForReader(card.kind, focus, { urgent: ATTENTION_WELLS, summoned: false }),
    });
    deck = picked.step.deck;
    // A question that comes on screen new is one that does not wait, and a blocker never waits.
    if (picked.main && !picked.step.onScreen) {
      check(
        !waitsForReader(picked.main.kind, focus, { urgent: ATTENTION_WELLS, summoned: false }),
        `seed ${seed} tick ${tick}: "${picked.mainId}" came on screen while the reader was busy elsewhere.`,
      );
    }
    for (const id of picked.step.waiting) {
      const card = pool.find((item) => cardId(item) === id);
      check(!card || !ATTENTION_WELLS.has(card.kind), `seed ${seed} tick ${tick}: the blocker "${id}" was held back.`);
      check(id !== deck.shown, `seed ${seed} tick ${tick}: the card on screen, "${id}", was counted as waiting.`);
    }
    // Nothing is lost: with nothing on screen, every open question either came up or is counted as waiting.
    if (!picked.main && pool.length > 0 && !picked.step.onScreen) {
      check(
        picked.step.waiting.length === pool.length,
        `seed ${seed} tick ${tick}: ${pool.length - picked.step.waiting.length} open question(s) neither on screen nor waiting.`,
      );
    }
    if (picked.main && picked.mainId) {
      if (!picked.step.onScreen) deck = placeCard(deck, picked.mainId, now);
      if (picked.live) lastLook = { id: picked.mainId, well: picked.main };
    }
    const after = deck.shown;
    const actedOnIt = actedAt > placedAt;
    const inGrace = goneSince !== null && now - goneSince < CARD_GRACE_MS;

    if (before && !answer && !personGone && (stillOpen || (!actedOnIt && (holding || inGrace)))) {
      check(after === before, `seed ${seed} tick ${tick}: "${before}" was replaced by "${after}" before the reader answered it.`);
      check(picked.step.onScreen, `seed ${seed} tick ${tick}: "${before}" was announced again although it was on screen.`);
      kept += 1;
      if (!stillOpen) keptStale += 1;
    }
    if (before && !stillOpen && !holding && goneSince !== null && !inGrace) {
      check(after !== before, `seed ${seed} tick ${tick}: "${before}" stayed although its question was done and nobody was on it.`);
    }
    if (after !== before) goneSince = null;
    if (before && answer) {
      answered += 1;
      check(after !== before, `seed ${seed} tick ${tick}: "${before}" stayed after the reader answered it.`);
      // The next in line is the first question that does not wait for the reader.
      const next = pool.find((item) => !waitsForReader(item.kind, focus, { urgent: ATTENTION_WELLS, summoned: false }));
      check(after === (next ? cardId(next) : null), `seed ${seed} tick ${tick}: after an answer, "${after}" came instead of the next in line.`);
    }
    if (before && personGone) {
      check(after !== before, `seed ${seed} tick ${tick}: "${before}" stayed after its person left the book.`);
    }
    if (before && after !== before) replaced += 1;
    check(
      picked.besideId === null || picked.besideId !== picked.mainId,
      `seed ${seed} tick ${tick}: the same card shows twice.`,
    );
    if (reply && before && stillOpen) {
      check(picked.mainId === before, `seed ${seed} tick ${tick}: a reply took the place of "${before}".`);
      check(picked.beside === reply || cardId(reply) === before, `seed ${seed} tick ${tick}: a reply to the reader is not shown.`);
    }
    if (picked.main && cardId(picked.main) !== picked.mainId) {
      check(false, `seed ${seed} tick ${tick}: the card shown is not the card on record.`);
    }
  }
}
const runs = `  random runs: ${kept} steps kept a card on screen (${keptStale} after its question left the list), ${answered} answers moved on, ${replaced} changes in all`;

// --- The reported cases --------------------------------------------------------------------------

{
  const present = (): boolean => true;
  const base = { reply: null, now: 20, acted: false, holding: false, present, urgent: ATTENTION_WELLS };
  // Typing in the story never hides the audience card: nothing about focus elsewhere reaches the deck.
  const audience = { kind: "audienceConfirm" };
  let deck = placeCard(EMPTY_DECK, cardId(audience), 10);
  const picked = pickCards({ ...base, deck, pool: [audience], lastLook: { id: "audienceConfirm", well: audience } });
  check(picked.mainId === "audienceConfirm" && picked.step.onScreen, "The audience card left the screen.");

  // The reading finishes during the layout question: the people's questions come after it.
  const layout = { kind: "layoutChoice" };
  deck = placeCard(EMPTY_DECK, "layoutChoice", 10);
  const read = pickCards({
    ...base,
    deck,
    pool: [{ kind: "castFix" }, { kind: "castAges" }, layout, { kind: "coverWords" }],
    lastLook: { id: "layoutChoice", well: layout },
  });
  check(read.mainId === "layoutChoice", "The layout card was replaced when the reading finished.");
  check(read.besideId === "castFix", "A blocker from the reading isn't shown beside the layout card.");

  // Portraits land while the cover words are typed: the cover card stays; the redraw offer comes beside it.
  const cover = { kind: "coverWords" };
  deck = placeCard(EMPTY_DECK, "coverWords", 10);
  const landed = pickCards({
    ...base,
    deck,
    pool: [{ kind: "castLooks", castId: "amanda" }, cover],
    reply: { kind: "redraw" },
    lastLook: { id: "coverWords", well: cover },
  });
  check(landed.mainId === "coverWords" && landed.besideId === "redraw", "Portraits landing replaced the cover card.");

  // The cover question drops out for one save: the card stays through it.
  const blip = pickCards({ ...base, deck, pool: [{ kind: "castAges" }], now: 40, lastLook: { id: "coverWords", well: cover } });
  check(blip.mainId === "coverWords" && blip.step.onScreen, "The cover card left during a moment its question was gone.");

  // A question closes while the reader is typing in its card: the card stays,
  // however long they take, and goes only once they answer.
  const notesCard = { kind: "pictureNotes" };
  let notesDeck = placeCard(EMPTY_DECK, "pictureNotes", 10);
  const later = [{ kind: "lookAlike" }, { kind: "castLooks", castId: "arthur" }];
  for (let wait = 0; wait < 50; wait += 1) {
    const typing = pickCards({
      ...base,
      deck: notesDeck,
      pool: later,
      now: 20 + wait * 1000,
      holding: true,
      lastLook: { id: "pictureNotes", well: notesCard },
    });
    notesDeck = typing.step.deck;
    check(typing.mainId === "pictureNotes" && typing.step.onScreen, "A card being typed in was replaced when its question closed.");
  }
  const next = pickCards({
    ...base,
    deck: notesDeck,
    pool: later,
    now: 60_000,
    acted: true,
    holding: true,
    lastLook: { id: "pictureNotes", well: notesCard },
  });
  check(next.mainId === cardId({ kind: "lookAlike" }) && !next.step.onScreen, "After the notes were answered, the next card didn't come.");

  // An offer the book finished by itself (the portrait it offered got drawn)
  // goes once nobody is on it: it would otherwise offer to pay for it again.
  const offer = { kind: "portraits", castIds: ["amanda"], names: ["Amanda"] };
  let offerDeck = placeCard(EMPTY_DECK, cardId(offer), 10);
  const done = [{ kind: "drawBook" }];
  offerDeck = pickCards({ ...base, deck: offerDeck, pool: done, now: 100, lastLook: { id: cardId(offer), well: offer } }).step.deck;
  const settled = pickCards({ ...base, deck: offerDeck, pool: done, now: 100 + CARD_GRACE_MS, lastLook: { id: cardId(offer), well: offer } });
  check(settled.mainId === "drawBook", "A portrait offer stayed after the portrait was drawn.");

  // A person taken out of the book takes their card with them, even while the reader is on it.
  const looks = { kind: "castLooks", castId: "amanda" };
  const out = pickCards({
    ...base,
    deck: placeCard(EMPTY_DECK, cardId(looks), 10),
    pool: [{ kind: "styleChoice" }],
    holding: true,
    lastLook: { id: cardId(looks), well: looks },
    present: (card) => card.castId !== "amanda",
  });
  check(out.mainId === "styleChoice", "A removed person's card stayed on screen.");

  // A portrait finishing changes the card's names, not the card.
  const drawing = { kind: "portraits", castIds: ["a", "b"], names: ["Arthur", "Amanda"] };
  const fewer = { ...drawing, castIds: ["b"], names: ["Amanda"] };
  check(cardId(drawing) === cardId(fewer), "A finished portrait made the portraits card a new card.");
  check(cardId({ kind: "castLooks", castId: "a" }) !== cardId({ kind: "castLooks", castId: "b" }), "Two people's looks are one card.");
}

// --- The reader's focus -------------------------------------------------------------------------

{
  const present = () => true;
  const base = { reply: null, now: 20, acted: false, holding: false, present, urgent: ATTENTION_WELLS, lastLook: null };
  const writing = readerFocus({ view: "story", storyFocus: "editing", drafting: false });
  const pool = [{ kind: "formatChoice" }, { kind: "layoutChoice" }, { kind: "coverWords" }, { kind: "storyDone" }];
  const waits = (focus: ReaderFocus) => (card: Card) => waitsForReader(card.kind, focus, { urgent: ATTENTION_WELLS, summoned: false });

  // Writing their own story: the format question waits; the story's own question comes.
  const busy = pickCards({ ...base, deck: EMPTY_DECK, pool: orderForFocus(pool, writing, ATTENTION_WELLS), waits: waits(writing) });
  check(busy.mainId === "storyDone", `While the reader writes the story, the guide brought up ${busy.mainId ?? "nothing"}.`);
  check(busy.step.waiting.length === 3, `While the reader writes the story, ${busy.step.waiting.length} questions wait, not 3.`);

  // Only book-shape questions open: nothing comes up, all three are kept and counted.
  const shapeOnly = pool.slice(0, 3);
  const quiet = pickCards({ ...base, deck: EMPTY_DECK, pool: shapeOnly, waits: waits(writing) });
  check(quiet.main === null && quiet.step.waiting.length === 3, "The format question interrupted the reader writing their story.");

  // The reader asks for them: the first comes up at once.
  const summoned = pickCards({
    ...base,
    deck: EMPTY_DECK,
    pool: shapeOnly,
    waits: (card) => waitsForReader(card.kind, writing, { urgent: ATTENTION_WELLS, summoned: true }),
  });
  check(summoned.mainId === "formatChoice", "Asking for the waiting questions did not bring one up.");

  // They stop writing: the next question comes up in the journey's order.
  const idle = readerFocus({ view: "story", storyFocus: null, drafting: false });
  const after = pickCards({ ...base, deck: EMPTY_DECK, pool: shapeOnly, waits: waits(idle) });
  check(after.mainId === "formatChoice" && after.step.waiting.length === 0, "After writing, the waiting question did not come.");

  // A card already up stays, however busy the reader becomes.
  const up = placeCard(EMPTY_DECK, "layoutChoice", 10);
  const stays = pickCards({
    ...base,
    deck: up,
    pool: shapeOnly,
    lastLook: { id: "layoutChoice", well: { kind: "layoutChoice" } },
    waits: waits(writing),
  });
  check(stays.mainId === "layoutChoice" && stays.step.onScreen, "A card on screen went away because the reader got busy.");

  // A blocker never waits, whatever the reader does.
  const blocked = pickCards({ ...base, deck: EMPTY_DECK, pool: [{ kind: "formatChoice" }, { kind: "castFix" }], waits: waits(writing) });
  check(blocked.mainId === "castFix", "A blocker waited while the reader wrote their story.");

  // A face picked: the people's questions are on topic and come first; the book's shape waits.
  const person = readerFocus({ view: "cast", storyFocus: null, drafting: false, person: true });
  const mixed = [{ kind: "layoutChoice" }, { kind: "castAges" }];
  const onPeople = pickCards({ ...base, deck: EMPTY_DECK, pool: orderForFocus(mixed, person, ATTENTION_WELLS), waits: waits(person) });
  check(onPeople.mainId === "castAges", `With a face picked, the guide brought up ${onPeople.mainId ?? "nothing"} before the ages.`);

  // Looking at the cast without being busy: people first, nothing held back.
  const looking = readerFocus({ view: "cast", storyFocus: null, drafting: false });
  const ordered = orderForFocus(mixed, looking, ATTENTION_WELLS);
  check(ordered[0]!.kind === "castAges" && ordered.length === 2, "Looking at the cast did not put the people's question first.");
  check(!waitsForReader("layoutChoice", looking, { urgent: ATTENTION_WELLS, summoned: false }), "A question waited although the reader was idle.");

  // A kind nobody listed is never held back: new cards are safe by default.
  check(questionTopic("somethingNew") === "other", "An unlisted card has a topic.");
  check(!waitsForReader("somethingNew", writing, { urgent: ATTENTION_WELLS, summoned: false }), "An unlisted card waited.");
  // Every blocker has a topic or is urgent: it never waits anyway.
  for (const kind of ATTENTION_WELLS) {
    check(!waitsForReader(kind, writing, { urgent: ATTENTION_WELLS, summoned: false }), `The blocker ${kind} can wait.`);
  }
}

// --- The book's setup as one card -----------------------------------------------------------------

{
  const merged = withBookSetup([
    { kind: "castAges" },
    { kind: "layoutChoice" },
    { kind: "pictureNotes" },
    { kind: "coverWords", own: true, fromStory: true },
    { kind: "formatChoice" },
  ]);
  check(
    merged.map((item) => item.kind).join(",") === "castAges,bookSetup,pictureNotes",
    `The setup card did not take the first setup question's place: ${merged.map((item) => item.kind).join(",")}.`,
  );
  const card = merged[1] as { parts?: string[]; own?: boolean; fromStory?: boolean };
  check(card.parts?.join(",") === "format,layout,cover", `The setup card's parts are out of order: ${card.parts?.join(",")}.`);
  check(card.own === true && card.fromStory === true, "The setup card lost how its cover words are worded.");
  const none = [{ kind: "castAges" }, { kind: "styleChoice" }];
  check(withBookSetup(none).length === 2 && withBookSetup(none).every((item, i) => item === none[i]), "Questions changed without any setup question open.");
  const coverOnly = withBookSetup([{ kind: "coverWords" }]);
  check((coverOnly[0] as { parts?: string[] }).parts?.join(",") === "cover", "Only the cover left is not a setup card about the cover.");
  // Settling one part keeps the same card on screen: no new question, no new line.
  check(cardId(withBookSetup([{ kind: "formatChoice" }, { kind: "coverWords" }])[0]!) === cardId(coverOnly[0]!), "Settling a part made the setup card a new card.");
}

// --- "Later" ---------------------------------------------------------------------------------------

{
  for (const kind of ATTENTION_WELLS) check(!canPutOff(kind, ATTENTION_WELLS), `The blocker ${kind} can be put off.`);
  check(!canPutOff("somethingNew", ATTENTION_WELLS), "A card nobody listed can be put off.");
  check(canPutOff("bookSetup", ATTENTION_WELLS) && canPutOff("styleChoice", ATTENTION_WELLS), "An ordinary question can't be put off.");
  // Put off: it waits while something else is open, or until the reader moves on; asking brings it back.
  check(stillPutOff({ summoned: false, othersOpen: true, movedOn: true }), "A put-off question came back while others were open.");
  check(stillPutOff({ summoned: false, othersOpen: false, movedOn: false }), "A put-off question came straight back.");
  check(!stillPutOff({ summoned: false, othersOpen: false, movedOn: true }), "A put-off question never came back once it was all that was left.");
  check(!stillPutOff({ summoned: true, othersOpen: true, movedOn: false }), "Asking for it did not bring a put-off question back.");

  // On the deck: the put-off card leaves, the next comes, and it is counted, not lost.
  const present = () => true;
  const setupCard = { kind: "bookSetup" };
  const later = new Set(["bookSetup"]);
  const step = pickCards({
    deck: EMPTY_DECK,
    pool: [setupCard, { kind: "styleChoice" }],
    reply: null,
    now: 50,
    acted: false,
    holding: false,
    lastLook: null,
    present,
    urgent: ATTENTION_WELLS,
    waits: (card) => later.has(card.kind),
  });
  check(step.mainId === "styleChoice", `After "Later", ${step.mainId ?? "nothing"} came instead of the next question.`);
  check(step.step.waiting.includes("bookSetup"), "A put-off question was not counted for later.");
}

report.push("Cards on screen");
report.push("  stay until answered, and while the reader is on them; new ones wait in line; replies and failures show beside");
report.push("  while the reader is busy elsewhere, questions on another subject wait and are counted; blockers never wait");
report.push("  format, layout and cover words are one setup card; \"Later\" puts a question off until it is all that is left");
report.push(runs);
notes.push("Cards: random runs of openings, failures, replies, questions leaving, people removed and answers around the card on screen");

export function checkGuideCards(): CheckResult {
  return { failures, notes, report, cases };
}
