# Books in several languages

A book can carry its story in up to three languages: one **lead** language and up to two more. The parent adds or removes languages at any time; every language tells the same story on every page, in its own words (rhymes, tone and sound kept, not translated word for word).

This is the design every phase builds against. Decisions are marked ✔ where the product owner confirmed them.

## Decisions

- ✔ **One lead language.** The book is written in it; the others follow it. The others may be edited directly, and those edits are kept (see "Who wins").
- ✔ **Up to three languages** per book.
- ✔ **Layout is the parent's choice per book**, applied by the page plan and the page layouts. First: paragraph by paragraph (default), sentence by sentence, facing pages, main + subtitle. Later: side by side, word sprinkle.
- ✔ **Rhyming books ask once per added language**: rhyme in that language too, or stay close to the words. Prose books never see the question. Whether a book rhymes is known: from the brief for our drafts, from the verse check (plus a cheap model call when unclear) for the parent's own words.
- ✔ **Guided mode** shows a "Languages" row on the brief review card; the chat asks out loud only on a signal (several browser languages, the parent mentions it, the last book had several).
- ✔ **The first language of a new book:** the language of the parent's last book, then the app language they chose, then the detected country (ahead of the shipping country, which is where a gift goes, not where the family lives), then the browser, then US English.
- ✔ **Pricing stays open.** Every translation step is booked under its own label so its cost can be watched first.
- ✔ **The lead language prints in the full text color; the others in a softer tone of it** (see "Telling the languages apart").

## The rule that makes it safe: every piece of text knows its language

Text is never matched to a language by position, order or guess. Each place that holds words carries its language explicitly, and code checks that the set is complete and has no strays.

| Where | Today | With several languages |
|---|---|---|
| Book | `config.contentLocale` | stays the **lead**; `config.languages = { others: BookLanguageId[], layout, rhyme: Record<lang, "rhyme" \| "close"> }` |
| Story before the pages exist | `config.storyText` (lead) | lead as today; each other language in `storyLanguages[lang]`, split into the same **segments** (paragraphs with shared ids) so a paragraph of one language is the paragraph of another |
| Page plan | `spread.text` (lead) | lead as today; `spread.translations[lang] = { text, from, hand? }`: `from` is the lead text it was made from, `hand` marks a parent's own fix |
| Page | one story box (`role: "story-body"`) | one story box **per language**, each with `lang` (absent means the lead, so every existing book stays valid) |
| Cover | title and subtitle boxes | title and subtitle per language the same way (`role` + `lang`); the layout decides whether the cover shows one or all |

`storyBoxOf(page)` becomes `storyBoxOf(page, lang)`, and the page-words gate (`core/book/pageWordsGate.ts`) keeps plan and box in agreement **per language**: the box with `lang: "en-US"` mirrors `spread.translations["en-US"]`, the lead box mirrors `spread.text`. A page with two boxes of the *same* language stays ambiguous, as today; two boxes of different languages no longer are.

**Invariants (a CI check, like `check:languages`):** every page with words has exactly one story box per book language (unless the parent removed one on purpose); no box, translation or segment holds a language the book does not have; every box's words equal its language's plan text after the gate; removing a language removes exactly its boxes and keeps its words in `storyLanguages` (adding it back is free); switching the lead swaps which field is the lead and never moves words between languages.

## Writing and translating

1. **The lead is written as today** (our pipeline, or the parent's own words).
2. **A style card** is read once from the lead: verse or prose, metre and rhyme scheme, refrains, sound words, the storyteller's voice, tone, age band. Our drafts already know most of it; for own words code reads verse and refrains, a short model call adds the tone.
3. **Each other language is written from the lead and the card, page by page (or segment by segment before the pages exist), all languages at the same time.** It may reword, never change what a page shows or what happens on it ("a cat" never becomes "a hat" for a rhyme).
4. **Checks in each language, in parallel:** the rhyme check and the verse editor on flagged lines (that language's pack), the age check, and a picture check: every character and object of the page is in every language's text.

Two or three languages take about as long as one. The creative steps (idea, writing, critique) never run per language.

## Who wins: which languages a change touches

The scope is decided per page, from what actually changed, so a one-word fix stays cheap and "make the end funnier" reaches every language.

**Typing in the editor or in a box on a page (language X, page P):**

| What changed | Scope |
|---|---|
| Spelling, punctuation, case, a word for its synonym (code: no new or lost names, the words otherwise the same) | X only. In another language than the lead it is marked `hand`. |
| A word or more whose meaning may matter ("dog" → "cat") | a lite model answers one question for page P, in about a second: *does this change what happens or what is shown?* No: X only. Yes: as below. |
| What happens or what is shown changed (a real change by `isRealStoryChange`, or the model's yes) | P is rewritten in every other language from X, in parallel; the chat says so, with Undo. |

**A change request in the chat:**

- **It names a language** ("in the English, call her Grandma"): that language only, on the pages it touches.
- **Otherwise it changes the story** ("make the end funnier", "add the dog to the picnic"): the lead is edited by the usual edit steps, then every page whose lead words really changed is rewritten in the other languages, in parallel. Pages that did not change are not touched.
- **A name** changes in every language (each language's form of it).
- The chat reports what it did: "Changed the ending in German; updated English and French on pages 11–12."

**Hand fixes survive** until the lead text of that page changes for real. Then the page is rewritten and the chat says the fix was replaced (Undo brings it back).

## The text editor

- Each paragraph (page, once pages exist) shows the lead, with the other languages under it, smaller and in the softer tone, each with a small language tag (DE, EN, FR). It reads like the "paragraph by paragraph" page.
- Each language is editable in place; the scope rules above apply.
- A paragraph being rewritten shows "updating" on the languages that follow and fills in when done.
- A filter: all languages, or one.

## Adding and removing languages

- A row of chips at the top of the editor and on the book: `Deutsch ★ · English · + Add`. The star is the lead. At three, "+" goes away.
- **Add:** a short picker with each language in its own name ("Français", "Türkçe"); for a rhyming book, the one question about rhyme. The new language then fills in page by page, as a draft streams.
- **Remove:** × on the chip, with Undo for a few seconds. The words are kept, so adding it back is instant and free.
- **Make lead:** on a chip's menu. Nothing is translated again; edits flow out from the new lead from then on.
- The chat does all of it too ("make it German and English", "drop the French").

## Pages, layouts and print

- **The page plan knows the languages.** It budgets words per page across all of them (two languages need about half the words per language, or more pages), and the layout decides where each language's box goes.
- **Layouts** become slot sets per language: paragraph by paragraph stacks the boxes; sentence by sentence interleaves sentences inside one shared box set (each sentence's languages as separate runs, each run tagged with its language); facing pages puts the lead on the left page and the second language on the right (two languages only); main + subtitle puts the lead large and the others smaller below it.
- **Fonts:** every font in a book must cover all its languages' letters (Turkish, Polish); the font picker filters by coverage.
- **Word targets:** the lead's target in a multi-language book drops (Phase 4 of the plan), so the page holds every language at the band's reading size.

## Telling the languages apart

- The lead prints in the box's text color (black, or the color measured from the art under it).
- The others print in a **softer tone of that same color**: mixed toward the background so it reads as gray on a light page and as a lighter tone on a dark one, never below a readable contrast (4.5:1 against what is behind it). Optionally italic.
- The order and tone are the same on every page of the book. No flags (a language is not a country); the small tag appears in the editor only, not in print.

## Build order

1. **Data and safety:** `config.languages`, `spread.translations`, `lang` on boxes, `storyBoxOf(page, lang)`, the per-language gate, segments in `storyLanguages`, the invariant check. Existing books unchanged.
2. **Translation:** the style card, rhyme detection for own words, page-by-page and segment-by-segment translation in parallel, the checks per language, cost labels.
3. **Scope of changes:** the editor and box edit rules, the chat's language-aware edits, hand fixes.
4. **The editor and the language chips**, add, remove and make lead, in the editor and in the chat; the guided-mode row on the brief review.
5. **Pages:** the page plan's word budget, the four layouts, the softer tone, font coverage, PDF and print.
6. **The first language of a new book** (the order above).
