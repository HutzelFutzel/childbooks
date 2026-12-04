/**
 * How fast a story that is being written appears on the page.
 *
 * The words come off the network in bursts: nothing for a moment, then forty
 * at once. Shown as they land, the page jumps. Shown at a fixed pace, a fast
 * model leaves the page lagging far behind the finished story. So the page
 * keeps its own pace: a calm reading rate while it is close behind, faster the
 * further behind it falls: a few words within a second, a whole story that
 * lands at once (a model that thinks first) over a few seconds. A burst sets
 * the pace, and the pace holds until the page has caught up, so the
 * last of a burst is not dragged out at a crawl. It only ever reveals whole
 * words, and holds back a word the model is still in the middle of writing.
 *
 * Pure: the page (`ui/guide/book/story/StoryStreamPage.tsx`) calls it once a
 * frame, and the invariants drive it with bursty, cut-up text.
 */

/** Words a second while the page is close behind the writing. */
export const REVEAL_WORDS_PER_SECOND = 22;
/** Whatever is waiting is shown within at most this long (a whole story arriving at once). */
export const REVEAL_CATCH_UP_SECONDS = 2.5;
/** A few waiting words are shown within about this long, so a steady stream is followed closely. */
const REVEAL_CATCH_UP_MIN_SECONDS = 0.6;
/** Each this many waiting words add a second to the catch-up, up to the most. */
const REVEAL_WORDS_PER_EXTRA_SECOND = 150;

/** How long the page gives itself to show `waiting` words: little for a few, more for a burst. */
function catchUpSeconds(waiting: number): number {
  return Math.min(REVEAL_CATCH_UP_SECONDS, REVEAL_CATCH_UP_MIN_SECONDS + waiting / REVEAL_WORDS_PER_EXTRA_SECOND);
}

export interface RevealState {
  /** Characters of the text on the page; always at a word's end (or 0). */
  shown: number;
  /** Part of a word earned but not yet shown, carried to the next frame. */
  carry: number;
  /** Words a second while catching up; held until nothing is waiting. */
  rate?: number;
}

/** The end of the word that starts at or after `from`: past any space before it, up to the next space. */
function wordEnd(text: string, from: number): number {
  let i = from;
  while (i < text.length && /\s/u.test(text[i]!)) i += 1;
  while (i < text.length && !/\s/u.test(text[i]!)) i += 1;
  return i;
}

/** Whole words in `text` from `from` on that are finished (followed by a space, or the text is final). */
function finishedWords(text: string, from: number, final: boolean): number {
  let count = 0;
  let i = from;
  for (;;) {
    const end = wordEnd(text, i);
    if (end === i) return count;
    if (end === text.length && !final) return count;
    count += 1;
    i = end;
  }
}

/**
 * The page after `elapsedMs` more of revealing `text`. `final` says the text is
 * complete, so its last word may show. A text that no longer begins with what
 * is on the page (the writing started over) starts the page over too.
 */
export function advanceReveal(
  state: RevealState,
  text: string,
  previous: string,
  elapsedMs: number,
  final = false,
): RevealState {
  let { shown, carry } = state;
  let held = state.rate ?? 0;
  if (shown > text.length || text.slice(0, shown) !== previous.slice(0, shown)) {
    shown = 0;
    carry = 0;
    held = 0;
  }
  const waiting = finishedWords(text, shown, final);
  if (waiting === 0) return { shown, carry: 0 };
  const rate = Math.max(REVEAL_WORDS_PER_SECOND, waiting / catchUpSeconds(waiting), held);
  const budget = carry + (Math.max(0, elapsedMs) / 1000) * rate;
  const words = Math.min(waiting, Math.floor(budget));
  for (let n = 0; n < words; n += 1) shown = wordEnd(text, shown);
  return words === waiting ? { shown, carry: 0 } : { shown, carry: budget - words, rate };
}
