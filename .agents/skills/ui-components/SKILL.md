---
name: ui-components
description: The shared buttons, type scale, radii, touch targets and button motion of books-frontend. Use whenever creating, changing, restyling or reviewing ANY user interface in books-frontend, even a small one - a page, dialog, form, card, banner, toolbar or call to action - and before writing a <button>, a link that looks like a button, an input, a font size, a border radius or a hover/press animation.
---

# UI components

The interface is built from a small set of shared parts. Use them; do not restyle them in place. `yarn check:ui` (also in CI) fails on new hand-made buttons, one-off font sizes and text under 12px.

## Buttons

Everything that looks like a button comes from `books-frontend/src/ui/components/Button.tsx`:

```tsx
import { Button, ButtonLink } from "../components/Button";

<Button onClick={save} loading={saving}>Save</Button>
<Button variant="secondary" size="sm" leftIcon={<Plus className="size-4" />}>Add a page</Button>
<ButtonLink href="/studio" size="lg">Create their storybook <ArrowRight aria-hidden className="size-4.5" /></ButtonLink>
```

- It **does** something: `Button`. It **goes** somewhere: `ButtonLink` (a real link; works in server components). Never an `onClick` that navigates.
- An element that can be neither (an editable link, a `<label>`): `className={buttonClass({ variant, size })}` from `ui/components/buttonStyles.ts`.

| Variant | For |
| --- | --- |
| `primary` | The main action of the screen. One per view. |
| `secondary` | Any other action. |
| `ghost` | Quiet: cancel, dismiss, learn more. |
| `subtle` | A secondary action that belongs to the brand. |
| `dark` | Confirming inside content (Apply, Redeem, Add), where coral would compete with the primary. |
| `danger` | Deleting, or anything that cannot be undone. |
| `magic` | AI generation and Sparks only. |
| `inverse` | On a coral or dark panel. |

| Size | Height | For |
| --- | --- | --- |
| `xs` | 32px (44px on touch) | Bars, toolbars, inline rows |
| `sm` | 36px (44px on touch) | Cards, dialogs' side actions |
| `md` | 44px | The default |
| `lg` | 52px | Marketing calls to action, paying |

Rules:

- All buttons are pills with a flat fill. No gradients, text shadows, colored glows or other radii.
- `className` on a button is for layout only (`w-full`, `mt-6`, `shrink-0`). To change a color, radius or height, pick another variant or size. If none fits, add one in `buttonStyles.ts`, so every screen gets it.
- Waiting is `loading`, not a hand-placed spinner.
- An icon-only button needs an `aria-label`.

Not buttons, and not covered: segmented controls and dock items (`ui/layout/chrome.ts`), selectable chips and tiles, toggles (`ui/components/Toggle.tsx`), the ribbon in the marketing header.

## Motion on buttons

**CSS, already built in. Do not add GSAP or framer-motion to a button.** Pressing, color changes and the arrow's nudge are `buttonStyles.ts`; they respect reduced motion. Hover and press fire constantly and must answer within a frame; a JavaScript tween per button adds work, fights React re-renders and feels slower.

GSAP (see the `gsap-react` skill) is right for choreography *around* a button, where several things move together or something is measured:

- the label changing (`SparksBadge`'s price rolling over): animate a `<span>` inside the button;
- the width gliding to a new label (`useSmoothWidth` in the marketing header);
- an entrance as part of a section's timeline: animate a wrapper, using `opacity`, not `autoAlpha`, so the button stays reachable by keyboard.

Never tween the button element itself: its `transform` belongs to the press.

## Type

| Class | Use |
| --- | --- |
| `text-xs` (12px) | The smallest there is: captions, badges, metadata |
| `text-sm` (14px) | Interface text, labels, descriptions people must read |
| `text-base` (16px) | Body copy; fields on touch |
| `text-lg` and up | Headings |

No `text-[13px]` and the like. Larger display sizes in `rem` are fine for marketing headlines.

Fonts: `font-editorial` (Fraunces) for headings on marketing pages and book titles, with `font-semibold` and an `@fontsource/fraunces/600.css` import in the page; `font-display` (Fredoka) for the app's own chrome; `font-hand` for handwritten notes; Inter for everything else.

## Radius

`rounded-full` buttons and pills · `rounded-xl` small controls · `rounded-2xl` panels and fields · `rounded-3xl` cards and dialogs. Other values only inside drawings (book covers, pages, paper).

## Touch and focus

- Every target is at least 44px on touch. For a control that is smaller with a mouse: `pointer-coarse:h-11` / `pointer-coarse:size-11`.
- Never remove a focus outline without replacing it. In Tailwind 4 `outline-none` also defeats `focus-visible:outline-2` on the same element.
- Form fields use `Field`, `Input`, `Textarea` and `Select`; `Field` links the label by itself.

## Emphasis

One thing per group stands out: one featured plan (`featuredPlanId`), one primary button. Highlighting two highlights neither.

## Before finishing

```bash
yarn check:ui
```

If it reports a place you improved, run `yarn check:ui --update`. Never use `--update` to let new drift through.
