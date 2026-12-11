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

## The rule that makes it safe: words and boxes are separate, and every line is bound

The words of a page and the boxes that show them are two different things. The words live in the page plan as **lines**; a box shows lines; each line in a box says which line and which language it is. A box no longer belongs to a language, so a page can be laid out any way the parent likes: one box per language, two languages alternating line by line in one box, the lead at the top and the others at the foot, a line moved into a speech bubble, three columns. The words stay correct whatever the arrangement, because they are matched by their binding, never by position, order or which box they sit in.

**The words (content), per page:**

```ts
spread.lines = [
  { id: "l1", text: { "de-DE": "Der Mond ist rund.", "en-US": "The moon is round." } },
  { id: "l2", text: { "de-DE": "Lotta schläft.",     "en-US": "Lotta sleeps." } },
]
spread.text = lead lines joined   // kept, so everything that reads it today still works
```

- A **line** is the unit the languages are aligned on: a verse line in a rhyming book, a sentence in prose. Its id is shared by all languages.
- The translator returns one text per line id (structured output keyed by id), so alignment comes from the translation itself, not from guessing afterwards.
- Each line's other-language text also remembers the lead text it was made from (`from`) and whether the parent fixed it by hand (`hand`).

**The boxes (presentation):** each paragraph of a text box is either

- **bound**: `source: { lineId, lang }`: it shows that line in that language, and editing it edits exactly that line in that language; or
- **free**: the parent's own extra text ("For Lotta, with love"), never touched by translation or the story.

A box can hold any mix of bound paragraphs from any languages, and any number of boxes on a page can hold bound paragraphs. Splitting, merging or moving boxes, and dragging a line from one box to another, keeps every binding.

| Where | Today | With several languages |
|---|---|---|
| Book | `config.contentLocale` | stays the **lead**; `config.languages = { others: BookLanguageId[], layout, rhyme: Record<lang, "rhyme" \| "close"> }` |
| Story before the pages exist | `config.storyText` (lead) | the same lines, at story level: the lead split into lines with ids, each other language in `storyLanguages[lang]` keyed by those ids; the page plan hands the lines on to the pages |
| Page plan | `spread.text` | `spread.lines` (above); `spread.text` stays as the lead lines joined |
| Text box paragraph | plain paragraph, the whole box mirrors `spread.text` | `source: { lineId, lang }` when bound; absent when free |
| Cover | title and subtitle boxes | title and subtitle as lines (`title`, `subtitle`), bound the same way |

**The page-words gate** (`core/book/pageWordsGate.ts`) works per binding instead of per box: for each bound paragraph, the paragraph and `spread.lines[lineId].text[lang]` must say the same thing; whichever changed is copied to the other, as today. Free paragraphs are left alone. A page with one story box and no bindings (every book today) is read as one box bound to all the lead's lines, so nothing changes for existing books until a second language is added; adding one binds the paragraphs.

**Line breaks:** Enter inside a bound paragraph is a soft break inside the same line (where the line wraps), never a new line of the story, so one language's typing can never shift another's alignment. A new line of the story comes from editing the lead (the page is re-split and the other languages follow for that page) or from an explicit "Split line here", which splits it in every language.

**What every page must hold (a CI check, like `check:languages`):**

- every line of the page, in every language of the book, is shown exactly once on the page, unless the parent hid it on purpose (`page.hiddenLines`);
- every bound paragraph points at a line and a language the page and the book have;
- every bound paragraph's words equal its line's text in that language after the gate;
- removing a language removes exactly its bound paragraphs (and a box left empty by that) and keeps its words in `storyLanguages`, so adding it back is free;
- changing the lead never moves words between languages;
- a layout change rearranges only boxes the layout placed; a page the parent arranged keeps its arrangement and is offered "Lay out again".

The chat addresses words the same way: "page 4 in English" resolves to that page's English lines, wherever they are shown.

## Writing and translating

1. **The lead is written as today** (our pipeline, or the parent's own words).
2. **A style card** is read once from the lead: verse or prose, metre and rhyme scheme, refrains, sound words, the storyteller's voice, tone, age band. Our drafts already know most of it; for own words code reads verse and refrains, a short model call adds the tone.
3. **Each other language is written from the lead and the card, line by line (one text per line id), page by page once pages exist, all languages at the same time.** It may reword, never change what a page shows or what happens on it ("a cat" never becomes "a hat" for a rhyme).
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

- Each line shows the lead, with the other languages under it, smaller and in the softer tone, each with a small language tag (DE, EN, FR). The editor shows the words, not the page arrangement: the same line is edited here and on the page.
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
- **A layout is only a starting arrangement**: it creates boxes and puts bound lines into them. Paragraph by paragraph: one box per language. Line by line: one box, the languages alternating line by line. Facing pages: the lead on the left page, the second language on the right (two languages). Main + subtitle: the lead large, the others smaller below it. After that the parent can rearrange anything (move a line to another box, add a box, split one), and the bindings keep every word correct.
- **Fonts:** every font in a book must cover all its languages' letters (Turkish, Polish); the font picker filters by coverage.
- **Word targets:** the lead's target in a multi-language book drops (Phase 4 of the plan), so the page holds every language at the band's reading size.

## Telling the languages apart

- The tone follows the language of each bound paragraph, not the box, so alternating lines in one box get alternating tones. A paragraph the parent styles by hand keeps their style.
- The lead prints in the box's text color (black, or the color measured from the art under it).
- The others print in a **softer tone of that same color**: mixed toward the background so it reads as gray on a light page and as a lighter tone on a dark one, never below a readable contrast (4.5:1 against what is behind it). Optionally italic.
- The order and tone are the same on every page of the book. No flags (a language is not a country); the small tag appears in the editor only, not in print.

## Build order

1. **Data and safety:** `config.languages`, `spread.lines`, bound paragraphs (`source`), the gate per binding, lines in `storyLanguages`, soft breaks, `hiddenLines`, the invariant check. Existing books unchanged.
2. **Translation:** the style card, rhyme detection for own words, line-by-line translation keyed by line id, all languages in parallel, the checks per language, cost labels.
3. **Scope of changes:** the editor and box edit rules, the chat's language-aware edits, hand fixes.
4. **The editor and the language chips**, add, remove and make lead, in the editor and in the chat; the guided-mode row on the brief review.
5. **Pages:** the page plan's word budget, the four layouts, the softer tone, font coverage, PDF and print.
6. **The first language of a new book** (the order above).
