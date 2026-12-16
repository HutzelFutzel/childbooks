---
name: multi-language-books
description: Rules for code that touches a book's words when a book can be in up to three languages - story lines (spread.lines, config.storyLines), bound spans (TextSpan.source), the page-words gate, adding/removing/leading languages, names per language, merging two devices. Use whenever reading or writing spread.text, config.storyText, a text box's paragraphs or spans, storyBoxOf, the page-words gate, the book merge, or anything that shows, edits, translates or prints a book's words; and before building any part of docs/MULTI_LANGUAGE.md.
---

# Books in several languages

A book has one **lead** language (`config.contentLocale`) and up to two others (`config.languages.others`). The design is `docs/MULTI_LANGUAGE.md`; read it before building any part of the feature. This skill is the set of rules code must follow so that the words in every language stay where they belong, whatever the reader does.

## The model in one paragraph

A page's words are **lines** (`spread.lines`): a verse line or a prose paragraph, with one id shared by every language and a text per language. The page's boxes **show** lines through **bound spans**: `TextSpan.source = { lineId, lang }`. Spans in a row with the same source are one shown piece (a run). Spans without a source are the reader's own text. `spread.text` is always the lead's lines joined, so everything that reads it keeps working. Before the pages hold the words, the story has the same lines in `config.storyLines`, following `config.storyText`.

## Rules

1. **Never match words to a language or a line by position**, order, box, or "the second paragraph". Find words by their binding (`runsOf`, `shownText`, `shownSources` in `core/book/lineBindings.ts`) and lines by id.
2. **Never write a bound span's text directly.** Change a line's words with `withLineTexts` (translation, editor, chat) or let the gate copy a box edit into the line. Rewording a box that has runs with `rewordParagraphs` would copy `source` onto the wrong words.
3. **Every write goes through the page-words gate** (`reconcilePageWords`, run by `projectsStore.mutateProject`). Pure helpers that return a book for a caller to read (as `setPageWords` and `core/book/languageEdits.ts` do) call it themselves. Do not add a second place that keeps page and plan in step.
4. **Languages come from `core/book/bookLanguages.ts`** (`leadLanguageOf`, `otherLanguagesOf`, `bookLanguagesOf`, `nameIn`), never from `config.languages` read raw.
5. **Adding, removing, and changing the lead** go through `withLanguageAdded`, `withLanguageRemoved`, `withLeadLanguage`. Removing keeps the language's words in the lines and its names in the setting; changing the lead moves no words and is refused while a line has no words in the new lead.
6. **Keep `source` on spans** in anything that rebuilds spans: the text editor, style changes, auto-fit, import, copy and paste. A run that loses its source becomes the reader's own text, and the line is shown again beside it.
7. **A soft break is not a line.** Enter inside a run splits it into two runs of the same line (`SOFT_BREAK` inside the line's text). Never create a new line from a reader's line break in a language other than the lead.
8. **Clearing:** clearing a non-lead line's words on a page takes it off that page (`hiddenLines`) and keeps its words; clearing a lead line removes the line in every language. Never put a line in `hiddenLines` back.
9. **Names:** the lead's names are the anchors' own; other languages in `config.languages.names[lang]`. A name the parent gave a person is never translated.
10. **No `locale.startsWith(...)`** to treat one language differently: read the language pack (`add-book-language` skill).
11. **Translation writes lines by id, never text by position.** Write other languages through `translateBookLines` (`core/pipeline/lineTranslate.ts`) and apply with `withBookTranslation`; a write you make yourself with `by: "translation"` carries `from` (what the lead said), so it is dropped if the lead moved on. Never send line ids to a model: key the lines (`L1`, `L2`…) and map back.
12. **Book a call per language:** a step that runs for one language is named `step@lang` (`bookTranslate@de-DE`), so the admin sees cost per language; billing reads the step before the `@`.
13. **Do not bring the other languages along yourself.** After a write, the studio's runner (`state/languageFollow.ts`) plans the follow-up from the book before and after (`planLanguageFollow` in `core/book/languageScope.ts`): it restamps, asks or rewrites. Code that edits words just writes the language it means to change. A write the runner must not follow (Undo, Redo, a restore, a change the reader aimed at one language, the runner's own writes) goes through `quietWrites` from `state/projectsStore.ts`.
14. **A reader's edit in another language is a hand fix:** write it with `by: "reader"` and `from` (the lead it was written against). Never write one with `by: "translation"`; it would be overwritten by the next follow-up.
15. **A chat skill that changes words takes an optional `language`** (`namedBookLanguage` in `core/guide/agent/commands/languageArg.ts`). A named other language is changed alone (a `write` with `languageOnly: true`, or an effect that applies quietly); the lead, named or not, is changed as before and the runner follows.
16. **Language actions go through `state/bookLanguageActions.ts`** (add, remove, make lead, rhyme mode, write again, what it says), never a hand-made `withLanguageAdded` write in a component or a skill: that is what keeps the chips and the chat the same, and each one a single Undo step.
17. **Rich text keeps bindings:** anything that turns spans into HTML and back (`ui/design/richText.ts`) carries `data-line` and `data-lang` on a bound run and reads them back.

18. **Where each language goes on a page is the layout's, then the parent's.** Arrange lines with `arrangePage` (`core/book/languageLayout.ts`), never by box position or order; respect `isLayoutOwned` (a page the parent arranged keeps its arrangement; offer "Lay out again"). Layout changes go through `withLanguageLayout` and the `setLayout`/`layOutAgain`/`moveLanguage` actions.
19. **The tone of a language is computed, never stored.** Draw a span's color with `spanInk` (`core/book/languageTone.ts`) in every renderer; never write a gray onto another language's spans. A color set by hand (`span.color`) wins. Restyling one language sets span-level style on that language's bound spans only.
20. **The cover's title and subtitle are lines** (`core/book/coverLanguages.ts`): the lead's live on the cover as before, the others in `config.languages.coverLines`. Change another language's cover line with `withCoverLine`; never write the `cover-languages` box's text yourself (the cover gate keeps it in step).
21. **Every font must print every language.** Read coverage from `core/config/fontCoverage.ts` and gaps from `fontGaps` (`core/book/bookFonts.ts`); offer only covering fonts (`fontsForBookLanguages`) and swap with `withFontSwapped`.
22. **Text never shrinks below the reading size and is never clipped.** A too-full page is found with `overflowingPages` and fixed by the parent's choice (`withPageWordsSmaller` above `readingFloorPct`, or another layout), never silently.
23. **A new line is a new id in every language, started in one.** Make it with `withLineInserted` (through `insertLine` in `state/bookLanguageActions.ts` in the studio), or, on a page, as a run marked `started` that the gate turns into a line. In another language than the lead it waits for the lead (`StoryLine.waiting`): use `isKeptLine`/`isWaiting` (`core/book/storyLines.ts`), never "has lead words", to decide whether a line stays; the follow-up writes it from that language. Never make a new line by splitting another one's text.
## Files

| What | Where |
| --- | --- |
| Types | `core/types.ts` (`BookLanguages`, `StoryLine`, `ScreenplaySpread.lines`, `BookConfig.storyLines`), `core/design.ts` (`TextSpan.source`, `LineSource`, `PageDesign.hiddenLines`) |
| The book's languages, names | `core/book/bookLanguages.ts` |
| Lines: split, join, match again, current or not | `core/book/storyLines.ts` |
| Runs: read, rewrite, remove, place missing lines, bind a plain box | `core/book/lineBindings.ts` |
| The gate for lined pages and the story's lines | `core/book/linedPageGate.ts` (called from `pageWordsGate.ts`) |
| Add, remove, lead, write line texts | `core/book/languageEdits.ts` |
| Two devices | `core/book/lineMerge.ts` (called from `guide/merge.ts`) |
| What must always hold | `core/book/lineProblems.ts` |
| The style card (verse, rhyme, refrains, sound words, voice, tone) | `core/book/styleCard.ts` |
| Which languages an edit reaches: classify, plan, follow | `core/book/languageScope.ts` (pure), `core/book/languageFollowUp.ts` (runs a plan with injected calls), `state/languageFollow.ts` (the studio's runner), `observeLocalWrites` and `quietWrites` in `state/projectsStore.ts` |
| Language actions (shared by the chips and the chat), the view, the checks | `state/bookLanguageActions.ts`, `state/languageView.ts`, `core/book/languageChecks.ts` |
| The editor: chips, lines, filter, checks | `ui/guide/book/languages/` (in `StoryView.tsx` and `StoryBriefWell.tsx`) |
| One language from the chat | `core/guide/agent/commands/languageArg.ts`, `pageWordsInLanguage` in `languageEdits.ts`, `reviseLanguageLines` and `askChangeScope` in `lineTranslate.ts`, routes `/ai/book-revise-language` and `/ai/book-scope` |
| Layouts, limits, word budget, moving a language | `core/book/languageLayout.ts`, the picker and page notes in `ui/guide/book/languages/LanguagePages.tsx` |
| Too-full pages and the reading floor | `core/book/pageOverflow.ts` (measure registered in `ui/design/designInit.ts`) |
| The softer tone | `core/book/languageTone.ts` (used by `ui/design/konva/textLayout.ts` and `ui/design/TextBoxView.tsx`); pass the book's `LanguageInks` (`useBookInks()`), not only the lead, so the third language and chosen colors show |
| Colors per language | `core/book/languageColors.ts` (`config.languages.colors`), set by `useBookLanguages().setLanguageColor` (the page editor's text toolbar, `ui/design/LanguageInkFields.tsx`) and the chat's `setTextColor` with a language, book-wide |
| One ink per book | `core/book/bookInk.ts` (read by `ui/design/autoInk.ts` and `StudioContext`): every page in the same ink and plate style, so language tones match across pages |
| Fonts per language | `core/config/fontCoverage.ts`, `core/book/bookFonts.ts`, `fontsForBookLanguages` in `ui/typography/fonts.ts` |
| Cover lines, the cover's languages box, the spine | `core/book/coverLanguages.ts` (called from `coverWordsGate.ts`), `spineTitleOf` in `ui/design/ServerRenderStage.tsx` |
| Print checks for languages | `preflightLanguages` in `core/print/preflight.ts` |
| New lines in any language | `withLineInserted`, `waitingLinesOf` in `languageEdits.ts`; `isWaiting`, `isKeptLine` in `storyLines.ts`; started runs in `linedPageGate.ts`; `insertLine` in `state/bookLanguageActions.ts`, `writeWaitingLines` in `state/languageFollow.ts`; the new row in `LanguageLines.tsx`, the new paragraph in `PageStage.tsx` and `TextStyleBar.tsx`; the chat's `addLine` in `commands/elements.ts` |
| Translation, its checks, "what it says" | `core/pipeline/lineTranslate.ts`, prompts in `core/prompts/bookLanguages.ts`, routes `/ai/book-translate` and `/ai/book-back-translate` in `functions/src/ai.ts`, client `bookTranslateRemote` and `bookBackTranslateRemote` |

## Prove it

- Add a scenario to `scripts/multi-language-invariants.ts` for every new way words can change (a new editor action, a chat skill, a layout), and end it with `clean(project, …)`, which runs `lineProblems`.
- Run `yarn check:multi-language`, then `yarn check:guide`, `yarn check:pages` and `yarn check:save`, which cover the gate's other callers.
- A chat skill that writes words also follows `guide-agent-skills` (it takes an optional language and follows the scope rules in `docs/MULTI_LANGUAGE.md`, "Who wins").
