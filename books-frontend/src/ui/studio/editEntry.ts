/**
 * Where Preview showed the book, just before Edit opened. Edit plays its
 * entrance from there, so the book is seen to stay and settle into its new
 * place rather than being swapped for another screen. Good for one entrance,
 * and only for a moment: a stale place means nothing.
 */
type Place = { left: number; top: number; width: number; height: number; at: number };

let remembered: Place | null = null;

/** The open spread's place on screen in Preview: the union of its pages (`data-edit-page`). */
export function rememberPreviewBook(): void {
  if (typeof document === "undefined") return;
  const rects = [...document.querySelectorAll<HTMLElement>("[data-edit-page]")]
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
  if (rects.length === 0) {
    remembered = null;
    return;
  }
  const left = Math.min(...rects.map((r) => r.left));
  const top = Math.min(...rects.map((r) => r.top));
  const right = Math.max(...rects.map((r) => r.right));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  remembered = { left, top, width: right - left, height: bottom - top, at: Date.now() };
}

/**
 * The remembered place, if it is fresh (the editor did not take long to load). It is kept until
 * {@link forgetPreviewBook}, so an entrance that is set up twice (React's strict mode) still finds it.
 */
export function peekPreviewBook(): DOMRectReadOnly | null {
  const place = remembered;
  if (!place || Date.now() - place.at > 4000) return null;
  return new DOMRect(place.left, place.top, place.width, place.height);
}

/** The entrance has played from it: it is good for one. */
export function forgetPreviewBook(): void {
  remembered = null;
}
