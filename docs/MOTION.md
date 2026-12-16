# Motion in the Chat studio

One language for everything that moves in the studio. Read it before adding or changing any animation. Code that drifts from it is caught by `yarn check:motion` and `yarn check:guide`; what a script cannot judge is caught by the review at the end.

## The idea

Parents are making a book for their child. The studio should feel like a calm, well-made picture book being put together by a careful craftsman: quick, quiet and exact. Playfulness belongs to the guide character and to the book's own pictures, never to the interface around them.

**Motion explains a change: what changed, and where.** If an animation does not answer one of those two questions, it is not added.

## The vocabulary is closed

There are exactly two kinds of motion in the studio.

1. **The edit choreography.** Every change asked for in the chat plays the same five moments: *read* (a violet pill where the answer will be), *travel* (the book glides to the part, only if it is out of view), *change* (a violet sweep, then the motion of its kind), *settle* (a coral ring held about 1.4s), *receipt* (a chip in the reply that points back and undoes). The kinds of change are the 13 in `books-frontend/src/core/guide/agent/motion.ts`. Nothing else plays when the book changes.
2. **Presence.** Panels, wells, cards and toasts appear and leave with the transitions in `books-frontend/src/ui/guide/motion.ts`: a rise of about 8px and a fade, or a size change. Sparks arriving in the navbar is presence too, with the settle ring (see below).

The only exception is **the guide's acting**: the character breathing, thinking, painting a picture in its frame, cheering when it lands. That is character animation with its own timing, and it stays inside the character and its frame.

A new kind of change, or a new moment, is a change to this document and to `motion.ts` in the same pull request, with design review. It is never added inside a component.

## Tokens

| | Value | Use |
| --- | --- | --- |
| Curve | `power3.out` (`GSAP_EASE`) | everything that arrives or settles |
| Travel curve | `power3.inOut` (`GSAP_EASE_TRAVEL`) | something crossing the screen: travel, reflow, moving pages |
| Speeds | 0.16s fast · 0.28s base · 0.5s slow (`DURATION`) | small state changes · most moves · larger moves |
| Travel | 0.6s | the book moving to a page |
| Settle | 1.4s held, then 0.28s out (`DURATION.settle`) | the coral ring |
| Violet `#8b5cf6` (`EDIT_TONE.working`) | the guide is at work, or a change is taken back | pill, sweep, wash, rewind ring, undone receipt mark |
| Coral `#f96a4d` (`EDIT_TONE.landed`) | your change has landed | settle ring, strike, receipt mark, the line from a receipt to its part |

No other curve, speed or accent color.

## The budget

- From the guide's answer to the settle: about 1.5s. The model's thinking time is the pill, not extra motion.
- One travel, one sweep and one settle per turn. A turn with several skills is one timeline: parts stagger by at most 60ms, and more than eight parts are grouped into one ring around them.
- One thing moves at a time in one place. Nothing animates beside the part that changed.
- Nothing loops once its work is done. Only work in progress may loop (the pill, the guide painting), and it stops when the work stops.
- Nothing moves that the reader did not cause. Pictures that land later are told with a toast; the book is not turned for them.
- The reader always wins: typing, a new message or a tap finishes the running timeline at once.

## Never

Bounce, overshoot, elastic or spring curves. Confetti, particles, sparkles, stars bursting. Shake or wiggle. 3D flips and tilts. Animated blur, glow or other filters. Color cycling or gradients that move. Parallax and scroll-driven effects in the studio. Sounds. Emoji. A celebration bigger than the coral ring.

## Reduced motion

Every animation has a still version, not a missing one: travel becomes an instant change of view, every change a 150ms crossfade, the settle ring stays still for two seconds. The meaning (what changed, where) must survive with no movement at all.

## Tools

GSAP is the studio's animation tool. Use it for anything new: every sequence (more than one step, or steps that wait for each other), everything in the edit choreography, Flip, SVG lines, anything on or over the canvas pages, and anything React does not render. Import it from `ui/lib/gsap` (plugins registered there), run it inside `useGSAP` so it is cleaned up, and check `prefersReducedMotion()`.

framer-motion stays only for what it does best and the studio already uses it for: one element entering or leaving (`AnimatePresence`), a layout change of a React list (`layout`), and the shared tokens' variants (`lineRise`, `wellIn`, `paneIn`). Do not start a sequence or a choreography in framer-motion, and do not move existing framer-motion code to GSAP unless it is being changed anyway: the reader would see no difference.

Whichever tool, the values come from `ui/guide/motion.ts`: `GSAP_EASE` and `EASE_OUT` are the same curve, `DURATION` serves both. A tool never brings its own look.

## How a change is played

1. Whatever writes the book for a turn (a skill in `state/guideAgent.ts`, a fact the interpreter heard in `state/chatStudio.ts`, an undo or redo through `rewinding` in `state/editStage.ts`) calls `capture()` just before the write and `play(events)` after it.
2. The events (`core/guide/edit/events.ts`) name the kind, the part, the units it landed on and, for page elements, where each one sat before and sits now. They are read from the book before and after, so they are true whatever made the change.
3. `capture` copies the page canvases in view and records where every hooked part is. The pages are drawn on canvases, so the change is shown by laying pieces of that copy over the new page and moving, striking, opening or fading them.

   The picture that counts is taken again at the moment the book changes in the store, while the screen still shows the old book (React draws the new one right after). `capture()` only arms that, so a turn can think for seconds first. The old picture then covers the book until the play starts from it. If the play comes too late, the cover fades and the play settles without replaying the change. The book never shows a change and then animates it again.
4. `EditStage` takes the play off the queue, brings the part into view if it is not there (and then shows only the settle, since the copy was of another place), and plays sweep, change and settle.
5. The reply keeps the events as its receipt.

**A book's other languages following an edit** (`state/languageFollow.ts`, `docs/MULTI_LANGUAGE.md`) plays as `words`: on `pageWords` once the pages exist, on `story` (the story editor, `*:story`) before. It is caused by the parent's edit, so it plays like one, and the chat says which languages and pages changed. `words · story` was added for it: the new lines write in over the story card with the violet wash.

Edits made on the canvas in Edit mode are direct manipulation and show themselves; the choreographer plays the book pane.

## Sparks arriving

The one moment outside the book: Sparks coming into the wallet, whatever brought them (a top-up, a gift, a grant, a membership month, a fair-price refund, an adjustment). It is presence with the edit's settle, played in the navbar's Sparks pill (`ui/layout/dock/DockSparks.tsx`):

1. A `+N` chip rises in beside the balance (about 8px, `DURATION.base`, `GSAP_EASE`). Inside a book, where the pill is only ✦, the pill opens for it.
2. It is held `ARRIVAL.hold` (1.2s).
3. It goes into the balance (`DURATION.slow`, `GSAP_EASE_TRAVEL`) while the number counts up from where it was; inside a book the pill folds instead.
4. The coral settle ring closes it around ✦ (`DURATION.settle`, then `DURATION.base` out).

What plays is decided by the wallet's ledger, not the balance (`core/billing/sparkArrivals.ts`): every new line with a positive amount, lines landing within 800ms as one, and Sparks that came in while the reader was away once on their next visit (up to seven days back). A balance that went down shows no motion; a number that grows only counts (`AnimatedNumber`, no pop). A click on the pill finishes the sequence. With reduced motion the chip and ring are shown still for `ARRIVAL.reducedHold` (2s) with 150ms crossfades, and a polite status line says what came in ("327 Sparks added: Returned: … cost less than estimated").

## Who owns what

- **The choreographer** (`books-frontend/src/ui/guide/edit/`) plays every edit. Components do not animate the result of an edit themselves; they mark their parts with `data-edit="<unit>:<part>"` (`*` for a part that belongs to no unit, such as `*:story`) and let it play. The open pages carry `data-edit-page="<unit>"`.
- **The receipt** (`ui/guide/edit/EditReceipt.tsx`) is the chat's end of a change: one chip per change, naming the part and where it is. Hover outlines the part and draws the coral line to it; click shows it again; undo plays it back as a rewind.
- **Skills** declare their kind and part (`CommandDef.motion`). The Claude skill `.claude/skills/guide-agent-skills` explains how.
- **Tokens** live in `books-frontend/src/ui/guide/motion.ts`. Components import them; they never write an ease or a duration by hand.

## How it is held

| Check | Catches |
| --- | --- |
| TypeScript | a skill without a `motion` |
| `yarn check:guide` | a kind and part with no animation; a skill that changes the book but shows nothing |
| `yarn check:motion` | new bouncy curves, hand-written eases or durations, endless loops, animated filters in `ui/guide` (a ratchet over `scripts/motion-baseline.json`: counts only go down) |
| Motion gallery (`/internal/motion`, development only) | every kind played side by side by the real choreographer, with every skill listed under the kind it declares, so the whole is reviewed as one piece. A new skill appears there by itself. |
| Review | the questions below |

## Review questions

Ask these of every pull request that adds or changes motion:

1. Does it explain what changed and where? If not, remove it.
2. Is it one of the five moments, one of the kinds, or presence? If not, it needs this document changed first.
3. Does it use only the tokens: one curve, three speeds, violet and coral?
4. Does it fit the budget and stop when its work stops?
5. Does it still say the same thing with reduced motion?
6. Seen in the gallery next to every other kind, does it look like the same hand made it?
