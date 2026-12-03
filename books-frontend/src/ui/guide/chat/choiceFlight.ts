/**
 * A tap on a card becomes the parent's own line: the pressed option flies into
 * the reply bubble that answers it.
 *
 * Cards don't know about the thread and the thread doesn't know which button
 * was pressed, so the link is a tiny shared note: a press inside a card records
 * where the option was on screen, and a tapped reader line that mounts right
 * after it starts from there (FLIP). A press that isn't followed by a line in
 * time is simply forgotten.
 */
import { gsap, prefersReducedMotion } from "../../lib/gsap";
import { DURATION, GSAP_EASE_TRAVEL } from "../motion";

interface Press {
  rect: DOMRect;
  at: number;
}

/** A line mounting later than this after the press was not caused by it. */
const LINK_MS = 1500;

let lastPress: Press | null = null;

/** Pointer-down / key handler for a card: remembers the option under it. */
export function notePress(event: React.PointerEvent | React.KeyboardEvent) {
  if ("key" in event && event.key !== "Enter" && event.key !== " ") return;
  const option = (event.target as HTMLElement | null)?.closest("button, [role='button'], [role='radio']");
  if (!option || (option as HTMLButtonElement).disabled) return;
  lastPress = { rect: option.getBoundingClientRect(), at: Date.now() };
}

/** A typed message leaving the field: its words fly up from where they were written. */
export function noteSend(field: HTMLElement | null) {
  if (!field) return;
  const rect = field.getBoundingClientRect();
  // The first line of text, not the whole (possibly tall) field.
  lastPress = { rect: new DOMRect(rect.left, rect.top, rect.width, Math.min(rect.height, 40)), at: Date.now() };
}

/** Fly a freshly mounted reply bubble in from the option that was pressed. */
export function flyFromPress(bubble: HTMLElement | null): void {
  const press = lastPress;
  lastPress = null;
  if (!bubble || !press || Date.now() - press.at > LINK_MS || prefersReducedMotion()) return;
  const to = bubble.getBoundingClientRect();
  if (!to.width || !to.height) return;
  // One scale for both axes, so the words never stretch; the bubble starts at
  // the option's left edge, vertically centered on it.
  const scale = Math.min(1.4, Math.max(0.8, press.rect.height / to.height));
  gsap.fromTo(
    bubble,
    {
      x: press.rect.left - to.left,
      y: press.rect.top + press.rect.height / 2 - (to.top + (to.height * scale) / 2),
      scale,
      opacity: 0.6,
      transformOrigin: "0 0",
    },
    {
      x: 0,
      y: 0,
      scale: 1,
      opacity: 1,
      duration: DURATION.slow,
      ease: GSAP_EASE_TRAVEL,
      clearProps: "transform,opacity",
    },
  );
}
