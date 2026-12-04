# Story editor redesign: prototype

Open `index.html` in a browser. It is self-contained (gsap and Flip are inlined).
The bar at the top switches states and pane width. "Play" runs the whole flow from the chat.

## The idea

One layout in every state: **title · page | rail · status bar**. The page never changes font,
width or position. Only the *content* of the rail head, the rail and the status bar changes,
and those changes are animated in place.

| Zone        | No edits                                   | Guide revising                 | Edits to review                                  |
|-------------|--------------------------------------------|--------------------------------|--------------------------------------------------|
| Rail head   | Story · sections · words / marked passage  | The chat instruction, working  | The chat instruction, "n of m still to review"   |
| Page        | Editable, sections as quiet headings       | Scope shimmers, rest dims      | Same text; marks ink in, with numbered pins      |
| Rail        | Section outline, fact notes, length meter  | Skeleton cards                 | One card per change beside its mark, with lines  |
| Status bar  | Word count, ready                          | "The guide is revising"        | Progress, Reject all, Accept all                 |

- There is no AI input in the editor. Changes are asked for in the chat; the editor only shows
  what was asked (read-only) and lets you review the result.
- Accept/Reject applies at once. The card folds into a one-line verdict with Undo, and the
  review closes on its own when every change is decided.
- Narrow pane: the rail hides; a pin opens its card under the mark; the status bar gets ‹ ›.

Rebuild after editing `src/prototype.html`:

```bash
node docs/prototypes/story-editor/build.mjs
```

(Uses `node_modules/gsap/dist`; pass another `gsap/dist` path as the first argument.)
