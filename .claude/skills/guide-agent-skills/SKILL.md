---
name: guide-agent-skills
description: How to add or change a skill of the Chat studio's guide (an agent command in books-frontend/src/core/guide/agent): its id, definition, motion on the book, receipt in the chat, copy, ideas and checks. Use whenever creating, renaming, splitting or changing a guide skill, touching GUIDE_COMMAND_IDS, commands/*.ts, CommandDef, CommandMotion or motion.ts, or when a change asked for in the chat should show on the book.
---

# Guide agent skills

A skill is something the guide can do to the book when the reader asks in the chat ("make the words bigger on page 4"). Every skill is one id and one definition. The interpreter, the admin toggles, the help answers, the suggestion chips and the invariants are all generated from that definition, so a skill that is defined right is wired everywhere.

The rule that matters most for the product: **every change asked for in the chat is shown on the book and tied back to the chat.** A skill never writes its own animation. It declares a `motion` (what kind of change, on which part), and the studio plays it with the same five moments for every skill:

1. **Read**: a violet pill in the chat where the answer will appear.
2. **Travel**: if the part is out of view, the book glides to it (only for changes the reader just asked for).
3. **Change**: a violet sweep over the part, then the motion of its kind.
4. **Settle**: a coral ring holds on the part for about 1.4s, then fades.
5. **Receipt**: the reply in the chat carries a chip that names the change, draws a line to the part on hover, and undoes it as a rewind.

Motion follows one language for the whole studio: `docs/MOTION.md`. Read it before choosing or adding a kind. In short: motion explains what changed and where; one curve, three speeds, violet for work and coral for a landed change; nothing bounces, sparkles or loops once it has settled. Playfulness belongs to the guide character and the book's pictures, never to the interface.

## Files to touch

| Step | File | What |
| --- | --- | --- |
| 1 | `books-frontend/src/core/guide/agent/ids.ts` | Add the id to `GUIDE_COMMAND_IDS`, in its group. |
| 2 | `books-frontend/src/core/guide/agent/commands/<area>.ts` | Add the `CommandDef` (below). |
| 3 | `books-frontend/src/core/guide/agent/motion.ts` | Only if no existing kind or part fits: add it there, with its description and allowed parts, and build its animation in the studio in the same change. |
| 4 | `books-frontend/src/core/guide/copy.ts` + `books-frontend/messages/en.json`, `de.json` | New guide lines (`GUIDE_LINE_KEYS`) and their text, in both languages. The guide says "du" and writes American English; the invariants check it. |
| 5 | `books-frontend/src/state/guideAgent.ts` | Only if the skill returns an `effect` (network, jobs, navigation): handle the new `CommandEffect` kind there. |
| 6 | The component that draws the part | Make sure the part carries its `data-edit` hook (below) so the studio can find it. |
| 7 | `docs/STUDIO-GUIDE-CHAT-AGENT-TESTS.md` | Add the manual test for the skill. |

The registry (`registry.ts`) and the admin settings (`core/config/guideAgent.ts`) pick the new id up by themselves.

## The definition

Copy a neighbor of the same area and change it. Required:

- `id`, `area`
- `motion`: see below. TypeScript refuses a definition without it.
- `summary`: when to use it, for the interpreter. One or two sentences, with what it is *not* for when another skill is close.
- `args` with a `hint` each, `examples` (at least two real phrasings), `help` (one line for help answers), `requires` (ids from `requirements.ts`).
- `suggest`: the idea chips it offers (`views`, `instant`, `duringDrawing`, `relevant`), or `false`.
- `run(project, args, ctx)`: pure. Return `write` with the new project and a `beat`, an `effect`, `ask`, `blocked`, `noop` (already that way) or `invalid`.

Also set `undoable: true` for every write the change log can take back, `impact` and `alwaysConfirm` for anything that removes something, `paid` for anything that spends Sparks, `structural` when pages are added, removed, moved or copied, and `aimsAtPages` when it acts on pages the reader names.

## Skills that change words

A book can be in up to three languages (`docs/MULTI_LANGUAGE.md`). A skill that changes a book's words (story, page words, title, subtitle, names):

- takes an optional `language` argument ("in the English, call her Grandma"), resolved with `namedBookLanguage` (`commands/languageArg.ts`); with one, it changes that language only: return the `write` with `languageOnly: true` (or apply an effect inside `quietWrites`) so the other languages are not brought along;
- without one, follows the scope rules in `docs/MULTI_LANGUAGE.md` ("Who wins"): change the lead only; the studio's follow-up runner (`state/languageFollow.ts`) rewrites the pages whose lead words really changed in the other languages. Never translate in the skill;
- writes through `core/book/languageEdits.ts` and the page-words gate, never into spans directly (`.claude/skills/multi-language-books/SKILL.md`);
- changes the book's languages only through `state/bookLanguageActions.ts` (as `commands/languages.ts` does with the `bookLanguages` effect), so the chat and the editor's chips do the same thing with the same Undo;
- a skill that changes how words look (size, color, font, emphasis) takes the same optional `language` and then restyles only that language's bound spans (`languageRestyle` in `commands/design.ts`); a skill that moves where the languages sit goes through `setLanguageLayout`/`moveLine` and `state/bookLanguageActions.ts`;
- names every language it touched in its receipt ("Changed the ending in German; updated English and French on pages 11–12").

## Choosing the motion

Pick the kind that describes **what the reader sees happen**, and the part where it happens. The full table and the allowed pairs are in `motion.ts` (`MOTION_PARTS`, `MOTION_DESCRIPTIONS`).

| Kind | When | Example skills |
| --- | --- | --- |
| `property` | a value changes in place | `setTextSize`, `setTextColor`, `setTextFont`, `editExtra` |
| `reflow` | things move to new places | `setTextAlign`, `moveText`, `setPagePicture` |
| `surface` | the paper changes color | `setPageColor` |
| `words` | words are rewritten | `setTitle`, `editPageWords`, `renamePerson` |
| `element` | something is added to or taken off a page | `addBubble`, `removeDecorations` |
| `structure` | a collection changes order or size | `addPage`, `movePage`, `addPerson` |
| `picture` | a picture is drawn or a version chosen | `editPicture`, `drawPortraits`, `restorePicture` |
| `review` | a text change that is proposed and reviewed | `reviseStory`, `draftStory` |
| `fact` | a fact on a card changes | `setPersonAge`, `describeAnchor` |
| `choice` | a choice is made or reopened | `setStyle`, `changeBookSetup` |
| `navigate` | only the view moves | `goToPage`, `openView` |
| `rewind` | undo or redo | `undo`, `redo` |
| `none` | nothing on the book changes | `checkPrint`, `signIn` (needs `why`) |

```ts
motion: { kind: "property", part: "pageText" },
motion: { kind: "none", why: "Opens the order screen; the book itself does not change." },
```

The part is the default place; the units come from the run (the pages the reader named, the chip, the scope), so a whole-book change plays on what is in view and staggers across it.

Rules, all checked by `yarn check:guide`:

- A pair outside `MOTION_PARTS` fails: there is no animation for it.
- `none` needs a `why` of at least a sentence.
- A skill in an area that changes the book (`book`, `design`, `pictures`, `pages`, `story`, `people`, `places`, `style`) cannot be `none`.
- When nothing fits, add the kind or part to `motion.ts` *and* its animation in the studio in the same change. Never pick a kind that "almost" fits to get past the check.

## The receipt in the chat

The reader must be able to see what changed and take it back. The beat you return is the reply. Give it a short `receipt` where it helps ("Text size 18 → 22"), name the page or person, and keep `undoable: true` for writes. The chip, the line to the part and the rewind undo come from the motion and the change log; a skill adds nothing for them.

## Hooks in the studio

The choreographer (`books-frontend/src/ui/guide/edit/`) finds a part through `data-edit="<unitId>:<part>"` (for example `data-edit="cast_maya:portrait"`, or `data-edit="*:story"` for a part that belongs to no unit). Page parts (`pageText`, `pageWords`, `paper`, `art`, `elements`) need no hook: they are found on the open page (`data-edit-page`) and placed by the element rects the change log gives. When a skill changes a part that no component marks yet, add the attribute to the element that draws it, on the outer box that should carry the ring.

Where a skill's change lands is read from the book before and after (`core/guide/edit/events.ts`, `landing`). A new part needs its landing there too. Build any new animation with GSAP (`ui/lib/gsap`, inside `useGSAP`, tokens from `ui/guide/motion.ts`); framer-motion is kept only for a single element entering or leaving and React layout changes (docs/MOTION.md, "Tools"). Animate only `transform`, `opacity` and `clip-path`; never animate filters. Respect reduced motion: the change then plays as a short crossfade and a still ring.

## Checks before pushing

```bash
cd books-frontend && npx tsc --noEmit -p . && cd ..
yarn check:guide
yarn check:motion
```

If `check:motion` fails, use the tokens from `books-frontend/src/ui/guide/motion.ts` instead of a hand-written ease or duration, and drop any bounce, endless loop or animated filter. Never raise `scripts/motion-baseline.json` to get past it. When you removed drift, run `yarn check:motion --update` so the baseline follows it down.

Open the motion gallery (`/internal/motion` on a dev server): the skill is listed under its kind, and the kind plays next to all the others. Then try the skill in the studio: ask for it in the chat with the part in view and out of view, check the receipt, hover it, undo it.
