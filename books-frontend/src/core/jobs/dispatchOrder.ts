/**
 * The order a job's tasks are handed to the queue.
 *
 * The fleet draws only so many pictures at once, so in a long book the first
 * tasks queued are the first pictures the reader sees. Those should be the ones
 * they look at first: the front cover, then the pages in book order, the back
 * cover last. A reference sheet goes just before the first picture that needs
 * it, so the pages it holds up are not left waiting behind pages that need
 * nothing.
 *
 * Pure: the caller says which ids are inside pages in book order and which
 * sheets each picture needs. Every id comes back exactly once.
 */
import { COVER_BACK_ID, COVER_FRONT_ID } from "../types";

export interface DispatchOrderInput {
  /** Inside page ids in book order. */
  pageOrder: readonly string[];
  /** The sheet ids a picture (page or cover) is drawn from, when they are drawn in the same job. */
  sheetsFor: (id: string) => readonly string[];
}

export function orderTasksForDispatch(ids: readonly string[], input: DispatchOrderInput): string[] {
  const present = new Set(ids);
  const sheets = new Set<string>();
  for (const id of ids) for (const sheet of input.sheetsFor(id)) if (present.has(sheet)) sheets.add(sheet);

  const rank = new Map(input.pageOrder.map((id, index) => [id, index]));
  const pictures = ids.filter((id) => !sheets.has(id));
  const front = pictures.filter((id) => id === COVER_FRONT_ID);
  const back = pictures.filter((id) => id === COVER_BACK_ID);
  const pages = pictures
    .filter((id) => rank.has(id))
    .sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
  const others = pictures.filter((id) => id !== COVER_FRONT_ID && id !== COVER_BACK_ID && !rank.has(id));

  const out: string[] = [];
  const placed = new Set<string>();
  const place = (id: string) => {
    if (placed.has(id)) return;
    placed.add(id);
    out.push(id);
  };
  for (const picture of [...front, ...pages, ...others, ...back]) {
    for (const sheet of input.sheetsFor(picture)) if (sheets.has(sheet)) place(sheet);
    place(picture);
  }
  for (const id of ids) place(id);
  return out;
}
