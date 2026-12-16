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
- ✔ **Pricing stays open.** Every translation step is booked under its own label (translation, style check, verse repair, back-translation, scope check, per language), and the admin story pipeline view shows what each added language cost per book, so a price can be set from real numbers.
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

- A **line** is the unit the languages are aligned on: a verse line in a rhyming book, a paragraph in prose (`sep` says whether a line break or a blank line follows it). Its id is shared by all languages and never reused. The sentence-by-sentence layout splits lines into sentences in every language when it is chosen (step 5).
- The translator returns one text per line id (structured output keyed by id), so alignment comes from the translation itself, not from guessing afterwards.
- Each line's other-language text also remembers the lead text it was made from (`made[lang].from`; a different lead text now means it is out of date) and whether the parent fixed it by hand (`made[lang].hand`).
- When the lead's text changes from outside (the assistant, the plan), its lines are matched again by their words (`relineText`): a line that stayed or was only edited keeps its id, and with it its other languages.

**The boxes (presentation):** each **span** of a text box is either

- **bound**: `source: { lineId, lang }`: it shows that line in that language, and editing it edits exactly that line in that language. Spans in a row with the same source are one shown piece (a run); or
- **free**: the parent's own text ("For Lotta, with love"), and the line breaks between runs, never touched by translation or the story.

Binding is per span, not per paragraph, because a verse line is a row inside a paragraph (a "\n" in its text), and so that languages can alternate row by row in one paragraph. A box can hold any mix of runs from any languages beside free text, and any number of boxes on a page can hold runs. Splitting, merging or moving boxes, and dragging a line from one box to another, keeps every binding.

| Where | Before | With several languages (built in step 1) |
|---|---|---|
| Book | `config.contentLocale` | stays the **lead**; `config.languages = { others, layout?, rhyme?, names?, style? }` (`core/book/bookLanguages.ts`); `style` is the read of the parent's own words (rhymes, tone) with the signature of the words it was read from (step 2) |
| Story before the pages exist | `config.storyText` (lead) | `config.storyLines`: the same lines at story level, following `storyText`; once pages hold the words, they are the story |
| Page plan | `spread.text` | `spread.lines`; `spread.text` stays as the lead's lines joined |
| Text box span | plain span; the whole box mirrors `spread.text` | `source: { lineId, lang }` when bound; absent when free |
| Names | `anchor.name` | the lead's stay on the anchor; other languages in `config.languages.names[lang][anchorId]`, read with `nameIn` |
| Cover | title and subtitle boxes | title and subtitle as lines, bound the same way (step 5) |

**The page-words gate** (`core/book/pageWordsGate.ts`, lined pages in `linedPageGate.ts`) works per binding instead of per box: for each shown line in each language, the runs and `spread.lines[…].text[lang]` must say the same thing; whichever changed is copied to the other, and when both changed the page wins, as for any page. Free text is left alone. A page that was never bound (every book in one language) goes through the old path unchanged; adding a language binds its story box row by row without changing how it looks.

**Line breaks:** Enter inside a bound run splits it into two runs of the same line: a soft break (`SOFT_BREAK`) inside that line, never a new line of the story, so one language's typing can never shift another's alignment. A new line of the story comes from editing the lead (the page is matched again and the other languages follow for that page) or from starting one, in any language (see "New lines").

**Clearing words on the page:** clearing a line's words in a language other than the lead takes that line off this page (`hiddenLines`) and keeps its words; clearing a lead line removes the line in every language.

**What every page must hold** (`core/book/lineProblems.ts`, run by `yarn check:multi-language` in CI on every scenario):

- every line of the page, in every language of the book, is shown (once, or in pieces split by the reader), unless the parent took it off on purpose (`page.hiddenLines`);
- every run points at a line and a language the page and the book have;
- every run's words equal its line's text in that language after the gate;
- every line has words in the lead; no line id repeats in the book;
- the plan's text and the story's text are the lead's lines;
- removing a language removes exactly its runs (and a box left empty by that) and keeps its words in the lines and its names in the setting, so adding it back is free and instant;
- changing the lead never moves words between languages (refused while any line has no words in the new lead yet);
- a layout change rearranges only boxes the layout placed; a page the parent arranged keeps its arrangement and is offered "Lay out again" (step 5).

**Two devices** (`core/book/lineMerge.ts`, from `guide/merge.ts`): when the only differences between two devices are the words of lines, each line in each language is merged on its own, and the pages show the merged lines. The same line in the same language changed differently on both is still a conflict for the reader.

**Where new words are placed** when a line gets words that are not on the page yet (`withMissingLinesShown`): the arrangement already on the page is followed. Rows alternating languages stay alternating; a language grouped stanza by stanza (or paragraph by paragraph) stays grouped; a language in a box of its own stays in it. Failing all that, next to the same line in another language.

The chat addresses words the same way: "page 4 in English" resolves to that page's English lines, wherever they are shown.

## Writing and translating

1. **The lead is written as today** (our pipeline, or the parent's own words).
2. **A style card** is read once from the lead: verse or prose, metre and rhyme scheme, refrains, sound words, the storyteller's voice, tone, age band. Our drafts already know most of it; for own words code reads verse and refrains, a short model call adds the tone.
3. **Each other language is written from the lead and the card, line by line (one text per line id), page by page once pages exist, all languages at the same time.** It may reword, never change what a page shows or what happens on it ("a cat" never becomes "a hat" for a rhyme).
4. **Checks in each language, in parallel:** the rhyme check and the verse editor on flagged lines (that language's pack), the age check, and a picture check: every character and object of the page is in every language's text.

Two or three languages take about as long as one. The creative steps (idea, writing, critique) never run per language.

**As built (step 2)** — `core/pipeline/lineTranslate.ts` → `translateBookLines`, route `/ai/book-translate`, applied with `withBookTranslation` (`core/book/languageEdits.ts`):

- **Style card** (`core/book/styleCard.ts`): verse or prose and the rhyme scheme from the language's own verse check, the metre, devices and storyteller from the brief (our drafts), refrains (lines that come back word for word) and sound words ("drip drip", "whooosh") from code. For the parent's own words, when the verse check cannot tell whether it rhymes, or the tone is unknown, one short call (`bookStyle`, optional) answers; the answer is stored in `config.languages.style` with the signature of the lead's words and read again only after they change.
- **Names first:** per language, one call decides what the people, places and things made of ordinary words are called ("der kleine Bär" → "Little Bear"), before any page, so every page says them the same way. Never a cast member's name or a name the parent chose (`nameEdited`); a name the book already has for that language wins.
- **One call per page per language**, all pages (four at a time) and all languages at once. Each line is sent under a short key (`L1`, `L2`…) and comes back as one text per key; ids are never shown to the model. Only lines that are out of date (`isLineCurrent`) are written, the page's other lines go along as "keep these"; a hand fix is rewritten only when the lead changed under it, or with `force`. The neighboring pages' lead words go along as context.
- **Checks per page:** every line came back, nothing was left in the original language, everyone the lead names on the page is named in the language (`mentions`, generous on purpose: it looks for a name gone missing), and prose sentences stay under the age group's ceiling where the lead does. A page that misses gets one repair call with the exact problems, kept only when it is no worse.
- **Rhymes per language**, on the whole language (a stanza can cross a page): the language pack's verse check finds pairs that do not rhyme; the verse editor (`storyVerse`'s model and prompt, in that language) rewrites only those pairs, and only lines written in this run may change. "Stay close" (`config.languages.rhyme[lang] = "close"`) skips it and tells the translator to prefer meaning over rhyme.
- **Each language's check** comes back with the result (`LanguageCheck`: lines written, rhymes ok/fixed/open/off/none, unnamed per page, long sentences, pages that failed): the source of "the checks in plain words" (step 4).
- **Writes are safe to apply late:** each carries what the lead said when it was written (`LineTextWrite.from`); a write the lead has since moved past is dropped, never marked up to date.
- **"What it says"** (`backTranslateLines`, route `/ai/book-back-translate`, action `bookBackTranslate`): lines of one language in the studio language, by line id, on request only. The studio keeps them until the line changes (step 4).
- **Cost:** actions `bookTranslate`, `bookStyle`, `bookBackTranslate` (admin: Models; prompts `bookTranslate/lines`, `bookTranslate/names`, `bookStyle/read`, `bookBackTranslate/lines`). Each call is booked under its step and language: `bookNames@fr-FR`, `bookTranslate@fr-FR`, `bookRepair@fr-FR`, `bookVerse@fr-FR`, `bookBackTranslate@fr-FR`, and `bookStyle` for the book. Repairs, the verse editor and the style read are our quality work and never billed. Admin → Analysis → Story pipeline, action "Book translation", shows "By language". The actions ship free in Sparks; price them once the costs are known.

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

**As built (step 3)** — the planner `core/book/languageScope.ts`, the runner `core/book/languageFollowUp.ts`, run in the studio by `state/languageFollow.ts`:

- **Every local write is planned**: the store tells its observers (`observeLocalWrites`) the book before and after each write. `planLanguageFollow(before, after)` compares the lines, by id, per language, and returns restamps, questions and rewrites. A book in one language, a change of lead, or pages added or removed plan nothing.
- **How much a line changed**, by code (`classifyLineChange`): the same words (punctuation, case, spaces) or a typo (a letter or two off on a word long enough to tell) are *minor*; one or two words swapped are a question of *meaning*; a name or a number touched, or more words, change the *story*. A rename is taken out first (`renamesIn`), so "Bär" → "Bärchen" across a page is a name, not a rewrite.
- **The lead changed**: minor → the other languages are restamped (`made.from` moves to the new lead text, so they stay current, `withLinesRestamped`); meaning → one question to the lite model (`bookScope`, route `/ai/book-scope`: "does this change what happens?"); story → the page's changed lines are written again in every other language. A write that changed every language of a line at once (a rename everywhere, a translation) is *followed* and only restamped.
- **Another language changed by hand** (the line is marked `hand`, its lead line did not change): minor → nothing; meaning → the same question; story → the line is written from that language into every other one, the lead included (`translateBookLines` with `source` and `lineIds`; the writes carry `fromLang`, and the source line is restamped to the new lead).
- **The runner** waits until the typing settles (`STORY_SETTLE_MS`), merges what came in meanwhile (`mergeFollowPlans`: a rewrite covers a question for the same page and language), asks all questions at once, translates per source language in parallel, and applies the result as one quiet write, recorded as one Undo step ("Other languages updated"). The toast says what changed ("Updated English and French on page 4."), names hand fixes that were written over, and offers Undo. "No" to a question keeps the edit in its language; no answer carries it along.
- **Quiet writes** (`quietWrites`): Undo, Redo, restores, the runner's own writes and a chat change aimed at one language are not planned again.
- **The chat**: `editPageWords` and `reviseStory` take an optional `language`, matched against the book's languages by name or code (`guide/agent/commands/languageArg.ts`). A named other language is changed alone, by the reader (a hand fix): `editPageWords` writes its lines (`pageWordsInLanguage`: "from" replaces a phrase in the line that has it; whole words must have one piece per line of the page, or it asks for the words to replace), `reviseStory` reworks that language's lines (`reviseLanguageLines`, route `/ai/book-revise-language`, on the story-edit model). The lead, named or not, is edited as before and the runner brings the others along.
- **Names**: renaming a person swaps the name in every language's lines (`withLinesRenamed`, inside `renamePersonEverywhere`); a name for one language only is `withNameIn` (rewrites that language's lines, by the reader).
- **Cost:** `bookScope` (optional action, ultrafast model, never billed) and `bookRevise@lang` (the story-edit model, metered as `storyEdit`). Admin → Analysis → Story pipeline labels them "Edit scope" and "One language changed".

## The text editor

- Each line shows the lead, with the other languages under it, smaller and in the softer tone, each with a small language tag (DE, EN, FR). The editor shows the words, not the page arrangement: the same line is edited here and on the page.
- Each language is editable in place; the scope rules above apply.
- A paragraph being rewritten shows "updating" on the languages that follow and fills in when done.
- A filter: all languages, or one.
- **"What it says"**, per language the parent may not read: a back-translation into the parent's own language (the studio's language), line by line, under the line, in a third, quieter style. Made only on request (one tap per language, then kept until the line changes), so it costs nothing unless used.
- **The checks in plain words**, per language, at the top of the editor: "Rhymes on every page · Everyone in the pictures is named · Fits the age group", or what is not yet ("Page 6 no longer rhymes in French, fixing it"). A parent who cannot read a language can still see that it was checked.

**As built (step 4)** — `ui/guide/book/languages/` (`LanguageChips.tsx`, `LanguageLines.tsx`), shown in the Story view (`StoryView.tsx`) under the title, and on the guided brief card (`StoryBriefWell.tsx`):

- **The chips:** `Deutsch ★ · English ▾ · + Add`. A chip's menu: make it the main language, rhyme or stay close (rhyming books only), what it says, write it again, take it off (with Undo in the toast). "+ Add" lists the languages the studio offers in their own names, with a search, and for a rhyming book asks the one question about rhyme. "+" hides at three languages, when the studio offers no other language. On a drawn book it adds the language to the pages too (step 5): the art never changes, the layout places the new lines, and any page that no longer fits is listed with its fixes. On a phone each menu is the studio's bottom sheet.
- **The actions** (`state/bookLanguageActions.ts`) are shared by the chips and the chat. Each is one Undo step: adding a language and its words written afterwards are one change (`useBookHistory.amendStructural`), and a whole-book Undo now puts the book's languages and the story's lines back with it (`StructuralSnapshot.words`). A language being written shows the violet working pill on its chip and its lines, and writes in with `words` (`pageWords`, or `story` before the pages exist).
- **The lines** (`LanguageLines`): every line in the main language with the others under it, smaller and softer, each with its tag (DE, EN). Every language is edited in place, as the reader (Enter is a soft break); a hand fix carries a ring on its tag. The filter shows all languages or one; the main language alone, and the story while it is written or reviewed, use the usual editor. A line being rewritten after an edit shows "Updating…"; "what it says" shows under each line in a quieter style once asked for (kept in memory until the line changes).
- **The checks in plain words** (`core/book/languageChecks.ts`), read from the book as it is: written on every page or which pages are missing or catching up, who the main language names on a page and this one does not, how many lines the parent changed, and whether it rhymes, from the last translation run (`config.languages.checked`, kept while that language's words are the ones checked).
- **The chat:** new skills `addLanguage`, `removeLanguage`, `setLeadLanguage`, `setRhymeMode`, `explainLanguage` (`core/guide/agent/commands/languages.ts`, effect `bookLanguages`). `setBookLanguage` in a book with several languages makes a language it has the main one and adds a new one, never moves the book whole. `renamePerson` takes a language ("in the English, call Oma Grandma", `withNameIn`); renaming in the main language says which languages keep their own name for that person. The follow-up after an edit is said in the chat ("Updated English on page 4."), with Undo in the toast. The first time a parent adds a second language, the guide explains it once (`languagesExplained`).
- **Guided mode:** the brief card has a "Languages" row with the same chips. A new book starts with the other languages of the parent's last book in the same main language (`rememberedOthers`), one tap to remove.
- **Typing on a page keeps the bindings:** the page editor's rich text carries each run's line and language (`data-line`, `data-lang`, and `lang` for hyphenation and screen readers) through typing (`ui/design/richText.ts`).

## New lines

A parent can start a new line of the story in **any** of the book's languages, by hand or in the chat; the others are written from it. A new line is always a new line id in every language, so it never shifts another line's alignment.

- **In the main language** it is a line like any other: the follow-up writes it in the other languages (a fresh line is a story change).
- **In another language** the line has words only there and **waits for the lead** (`StoryLine.waiting`): the follow-up writes every other language from it, the main one included, and the mark goes the moment the lead has words. While it waits it is shown in its language; the Story tab says "Not written in … yet" with "Try again" (`writeWaitingLines`) when the follow-up failed, the print check blocks on it (`line-not-written`), and the main language cannot change. Its words changed while it waits: written again from them (a translation of the old words is dropped, as any late write). Cleared before it was written: gone, in every language. A lead edit from outside keeps it after the line it followed (`relineText`).
- **One write for everything:** `withLineInserted` (`core/book/languageEdits.ts`), through the action `insertLine` (`state/bookLanguageActions.ts`) in the Story tab, and as a plain write from the chat's `addLine`. Not quiet: the follow-up runner (`languageScope.ts`) plans it.

**The Story tab** (`LanguageLines.tsx`): Enter at the very end of a line opens an empty row under it; Enter inside a line (or Shift+Enter) stays a soft break. The row's tag is a choice of the book's languages, starting on the language of the row Enter was pressed in (the filtered one when one language is shown); one tap switches it. Leaving the row or Enter at its end makes it a line (Enter opens the next row); Esc, or leaving it empty, takes it away. A "+" between lines on hover, and "Add a line" under each page's last line, open the same row.

**The page editor** (`PageStage.tsx`): Enter at the very end of a paragraph that shows a line starts a new paragraph bound to a new line id in that paragraph's language, marked `started` (`LineSource.started`, `data-new-line` in the editor's HTML). The text bar shows "New paragraph in DE · EN · Only here": a language, or the parent's own words on this page only (free text, never translated). The page-words gate makes a started run a line (step 0 of `linedPageGate.ts`: after the line shown before it, a verse row when in the same paragraph, else a paragraph) and takes the mark off; an id the book already uses elsewhere (a copied run) is never taken, and words bound to an unknown line without the mark leave the page as before.

**The chat** (`addLine`, `core/guide/agent/commands/elements.ts`): "on page 4 add a line in English: …", "after “Lotta sleeps” add a line where the cat yawns" (the guide writes one short line when only told what it should say). `language` is the language the words are in; without one, the main language. It never changes the words already there; a book in one language gets a new paragraph. `editPageWords` refusing new words for the wrong number of lines points to it. Suggestion chip on a book in several languages: "Add a line in English".

## Names in every language

- Every person, place and thing has one name per language (the lead's on the anchor, the others in `config.languages.names[lang]`, by anchor id, read with `nameIn`). Every line in that language uses it, and the picture check matches by it.
- **The child's own names (and every name the parent gave a person) are never translated.** Names that are words ("Bear", "Little Owl", "the Red House") are translated once, when the language is added, and the parent sees and can change each in the cast card: "Bär (Deutsch) · Bear (English) · Ours (Français)".
- Renaming in one language changes that language only (a name is the parent's choice, not a mistake to carry over); renaming in the lead asks once whether the other languages follow ("Rename the bear in English and French too?"), because a nickname may be meant for one language.

## Cover, spine and the other printed words

- **Cover:** title and subtitle are lines like any other (`title`, `subtitle`), one per language, bound to the cover's boxes. The cover layout shows all languages (the lead large, the others below in the softer tone) or the lead only, the parent's choice.
- **Spine:** the lead title; "Lead title · Second title" when both fit the spine at no less than 80% of the lead title's size (decided when the cover renders).
- **Dedication, back-cover text and the parent's own extra text:** free text by default (never translated). The parent can turn one into lines ("in all languages"), which binds it like story text.
- **The library and every list show the lead title.** The book's languages show as a small "DE · EN" under it.

## Adding a language to a book that already has pictures

- The art never changes. The new language's lines are placed on every page by the book's layout, into the existing boxes where the arrangement is the layout's, and as a new box under the last one where the parent arranged the page themselves.
- **Pages that no longer fit** are listed at once, with the fix for each: "Page 7 is too full: make the text a little smaller · move the English to the facing page · split the page". The text is never shrunk below the age group's reading size without the parent choosing it, and nothing is clipped.
- The same applies to a rewrite that makes a line longer: the page that overflows is named in the chat's reply.

## Undo and other devices

- **One action, one Undo step:** adding a language, removing one, making another the lead, the automatic rewrites after an edit (the edit and the other languages' new lines are one step), accepting or changing a name.
- **Two tabs or devices:** the book's saves already detect a write from an older version. Line edits merge by line and language: two people editing different lines (or the same line in different languages) both keep their edits; the same line and language edited on both sides is the existing conflict, shown as today.
- Undo restores bindings with the words, so an undone line edit can never leave a box pointing at a line that is gone.

## A finished book in several languages

- The library card carries "DE · EN · FR"; the preview (flipbook) has a switch: all languages, or one, so the parent can read the book as each reader will.
- The book's languages are suggested again: a family whose last book was German and English gets that pair offered on the next brief (the same row, already filled, one tap to remove), in line with the first-language rule.

## When a layout cannot hold the text

- **A taller strip for two or three languages.** "Picture above the words" gives a book in two or three languages the lower third of the page instead of the lower quarter (`config.textBand: "tall"`, `LayoutSpec.tallSlots`), and the picture above it is drawn at the wider, shorter shape that is left. The band follows the languages only while no page has a picture (`withTextBand` in `core/book/textBand.ts`, applied when a language is added or taken off); once a page is drawn it stays, so no picture changes shape, and a language added later is fitted by the text size and the overflow fixes. Books made before it read as `standard`.
- **One judge of fit: `bookFit` (`core/guide/bookFit.ts`).** The chat's question, the Create card's "ready", the line on the Story tab and the chat skills all read this one verdict, and none measures on its own, so they cannot disagree. Before the pages are planned (or while a new plan is made) it estimates from the words: `pageRoom.ts` wraps each page's words line by line in every language with the book font's real glyph widths (`glyphWidths.ts`, from the font files by `scripts/gen-glyph-widths.mjs`), counts a language not yet translated at its usual length (`textLengthFactor`), and cuts a paragraph too long for one page between its sentences, as the page plan does; a sentence too long for any page is never counted as fitting. Once the plan is current it measures the real text boxes (`overflowingPages`), and the real pages win; only a plan made for the book as it is now is measured (`planBasisMatches`), so pages added for a measurement are never measured against the old plan again. Pages are added for a measurement once per story (`fitPages.measured`, capped by `maxFitPages`); a new plan that is still full keeps its pages and has the words on its full pages set smaller, like drawn pages (`plannedPagesSettled`). Once a page is drawn it cannot move, so the guide fixes it on the page by itself (`shrinkOverflowingPages`, run by `shrinkDrawnPages`): the words are set to the largest size that fits, never below the reading floor (85% of the book's size), and the guide says which pages it changed. Only a page that does not fit even at the floor is left as a row in the Story tab. `scripts/fit-estimate-invariants.ts` (in CI) lays real pages out with the editor's own layout and the real Itim font and fails if the estimate is ever more hopeful than the layout.
- **At most one question about pages: hardcover or softcover.** It is asked while both covers are possible, right after the book setup, and the page plan waits for it. It says why it matters: "A hardcover is sturdy and made to last through years of bedtime reading. It needs a few more pages, so your story gets more room, with big, easy-to-read text on every page. A softcover is lighter and costs less." Because a hardcover's extra pages also give the words their room, the one answer settles both: **Hardcover** gets the hardcover's pages (or more, if the words need them); **Softcover** gets the pages the words need at the usual size ("a few more pages so every word fits" when that is more than the story alone fills). No page counts or point sizes. When the cover is settled, or the shape has no hardcover, and the words need more room, nothing is asked: the guide adds pages (or, when a sentence is too long for any page at the usual size, sets the text a little smaller), says so (`fitAutoPages` / `fitAutoSmaller`), and plans again (`autoFitOption`, taken once: `fitOptionChanges`). The Create card waits meanwhile. Words that arrive after the plan (a translation) are measured on the real pages as they are, and the estimate counts a translation at its real length once most lines have one; so a page never stays overflowing before anything is drawn. Page-by-page fixes only appear once the pages cannot move.
- **The page plan cuts to the box.** The screenplay counts the lines each page needs in every language against the box's room; a page past it is re-cut before any picture is drawn, by whole paragraphs so that the fullest page is as empty as it can be (`fitCut`).
- **A story box never grows over the picture.** It grows inside its slot (`autoHeightRect`); one that already did is put back by the body fit. Words that still do not fit start at the top of the box, so the cut falls after the last line, never above the first.

- Each layout has limits: facing pages holds two languages; sentence by sentence needs short sentences (up to about age 7); three languages paragraph by paragraph need short pages. When the chosen layout cannot hold the book's text at its reading size, the studio suggests the layout that can ("Three languages fit better as main + subtitle"), never fails or squeezes.
- **Verse with "close translation":** the lead's line breaks are kept in the other languages only where a line exists in both; a close translation that runs two verse lines together is one line in that language, bound to both line ids (shown once), so the alignment still holds.

## Showing it the first time

- The first time a parent adds a second language (to any book), the guide explains it once in the chat, in three short lines: which language leads, that changes flow from it to the others, and that the softer text is the other language. A link "Show me" travels to the first page that shows both. Never shown again.

## Experience and motion

The feature follows the studio's existing rules, without exceptions:

- **Components and type:** `.claude/skills/ui-components/SKILL.md` (shared buttons, type scale, radii, touch targets). The language chips are the studio's chips; the picker is the studio's sheet.
- **Motion:** `docs/MOTION.md`. Its vocabulary is closed, and this feature fits it without a new kind:
  - adding or removing a language, a rewrite in the other languages after an edit, and a rhyme-mode change are `words` on `pageWords`: the new lines write in (or the removed ones strike and lift), page by page as they arrive, one timeline with the edit that caused them (one sweep, one settle);
  - making another language the lead, choosing a layout and moving a line between boxes are `reflow` on `pageText`: the lines slide to their new places;
  - "updating" on a line is work in progress (the violet pill), and stops when the line is done.
  **One gap:** before the pages exist, the words live in the story editor, and `words` has no `story` part today (only `review` does). Playing a language's lines writing into the story editor needs `story` added to `words` in `core/guide/agent/motion.ts` and `docs/MOTION.md`, with design review, in step 4. Anything else that does not fit goes the same way, never around it. Built with GSAP (`ui/lib/gsap`, `useGSAP`, tokens from `ui/guide/motion.ts`), reduced motion respected (a crossfade and a still ring).
- **Intuitive means:**
  - everything can be done in the editor **and** in the chat, with the same result and the same Undo (see "The chat's skills");
  - every language action is at most two taps from where the parent is (the chips row is always visible when the book has languages);
  - the parent always sees what is happening and where: which lines are updating, which page overflows, which language was checked;
  - nothing changes that the parent did not cause, except the other languages following an edit, which is always named in the reply;
  - nothing asks a question the book already answers (the rhyme question only for rhyming books, the layout question only when the chosen one cannot hold the text).
- **Language on the page:** every bound paragraph carries its language (`lang` attribute in the editor, the preview and the print HTML), so hyphenation, quotation marks and screen readers follow the right language.
- **Copy:** American English in the studio's English, as everywhere; language names in their own language in the picker, in the reader's language elsewhere.

## The chat's skills (and the editor's equal)

Every change is possible both ways. The chat's skills follow `.claude/skills/guide-agent-skills/SKILL.md` (definition, motion, receipt, copy, tests).

**New skills:**

| Skill | Example | Motion | In the editor |
|---|---|---|---|
| `addLanguage` | "add English", "make it German and English" | `words` · `pageWords` | "+ Add" chip |
| `removeLanguage` | "drop the French" | `words` · `pageWords` | × on a chip |
| `setLeadLanguage` | "make English the main language" | `reflow` · `pageText` | chip menu: "Make lead" |
| `setLanguageLayout` | "put the languages line by line" | `reflow` · `pageText` | layout picker |
| `setRhymeMode` | "translate the French closely instead" | `words` · `pageWords` | chip menu: "Rhyme / Close" |
| `explainLanguage` | "what does the Turkish say?" | `none` (shows the back-translation; the book does not change) | "What it says" |
| `moveLine` | "put the English of page 3 in the bubble" | `reflow` · `pageText` | drag a line between boxes |

**Changed skills:** each skill that changes words takes an optional language, and without one follows the scope rules ("Who wins"):

- `editPageWords`, `reviseStory`, `draftStory`, `checkStory`: language-aware edits; the reply names every language touched ("Changed the ending in German; updated English and French on pages 11–12"); `checkStory` reports per language.
- `setTitle`, `setSubtitle`, `editCoverWords`: per language.
- `renamePerson`: per language, with the follow question for the lead.
- `setBookLanguage`: today it moves the whole book to another language; with several languages it asks whether the parent means switching the lead or adding one, unless the words say it.
- `setTextColor`, `setTextFont`, `setTextSize`, `setTextEmphasis`: "the English" targets that language's lines on the pages named; fonts offered only where they cover every language's letters.
- `checkPrint`: every language fits, every font covers its letters, the spine.
- `goToPage`, `listChanges`: understand languages ("show me the French on page 4", "what changed in English").

**Repo skills for the agents that build it:** `guide-agent-skills` gains the rule that every skill writing words takes a language and follows the scope rules. A new `multi-language-books` skill (written with step 1, when its files exist) holds the rules for code: words are lines, boxes show bound lines, never match by position, the gate and the check per binding, where each piece lives, and the check to run. `add-book-language` points to it.

## Adding and removing languages

- A row of chips at the top of the editor and on the book: `Deutsch ★ · English · + Add`. The star is the lead. At three, "+" goes away.
- **Add:** a short picker with each language in its own name ("Français", "Türkçe"); for a rhyming book, the one question about rhyme. The new language then fills in page by page, as a draft streams.
- **Remove:** × on the chip, with Undo for a few seconds. The words are kept, so adding it back is instant and free.
- **Make lead:** on a chip's menu. Nothing is translated again; edits flow out from the new lead from then on.
- The chat does all of it too ("make it German and English", "drop the French").

## Pages, layouts and print

- **The page plan knows the languages.** It budgets words per page across all of them (two languages need about half the words per language, or more pages), and the layout decides where each language's box goes.
- **A layout is only a starting arrangement**: it creates boxes and puts bound lines into them. Paragraph by paragraph: one box per language. Line by line: one box, the languages alternating line by line. Facing pages: the lead on the left page, the second language on the right (two languages). Main + subtitle: the lead large, the others smaller below it. After that the parent can rearrange anything (move a line to another box, add a box, split one), and the bindings keep every word correct.
- **Fonts:** every font in a book must cover all its languages' letters (Turkish ı ş ğ, Polish ą ł ż, French œ). Each font in the catalog lists the scripts it covers; adding a language checks the book's fonts first and offers the nearest covering font for any that do not ("Your title font has no ł; switch to a similar one?"), the font picker only offers covering fonts, and the print check fails a font that would be swapped silently.
- **Word targets:** the lead's target in a multi-language book drops (Phase 4 of the plan), so the page holds every language at the band's reading size.

**As built (step 5)** — the pages side, shown under the chips in the Story view (`ui/guide/book/languages/LanguagePages.tsx`):

- **Layouts** (`core/book/languageLayout.ts`): `paragraphs` (default, one box, each paragraph followed by its other languages), `sentences` (one box, sentence by sentence; lines get soft breaks at sentence ends in every language when the counts match), `facing` (side-by-side boxes, two languages), `main-subtitle` (the lead's box, the others stacked under it at 0.8 size). `arrangePage` builds a page from its lines and leaves a mark (`PageDesign.languageLayout`: layout, area, shape, boxes already placed by hand). A page is the layout's while its shape matches the mark and no box was newly moved by the parent; otherwise it is the parent's, kept by every layout change and offered "Lay out again". The gate re-arranges a layout's page when what it shows no longer matches the lines.
- **Limits and the word budget:** `layoutLimit` (facing holds two languages; sentence by sentence needs readers up to about age 8 and sentences up to 12 words; three languages paragraph by paragraph need short pages), `layoutThatFits` suggests the one that can. `wordsPerPageFor` gives the page plan ×0.55 of the words for two languages, ×0.4 for three.
- **Too full:** `core/book/pageOverflow.ts` measures each page with the renderer's own text measure (registered by `designInit.ts`) and offers "Smaller words" (never below 85% of the book's reading size, `readingFloorPct`) or another layout. The book-wide fit (`fitBookBodyText`) keeps that floor on a multi-language book. The chat's follow-up names too-full pages. The print check blocks on them (`text-too-full`).
- **The softer tone** (`core/book/languageTone.ts`): `spanInk` gives a bound span of another language its box's color mixed toward its plate or the paper, at least 7:1 on paper and 4.5:1 on a plate; the lead and any color set by hand are untouched. The editor, preview and print draw through it; print and PDF carry `lang` on every bound span.
- **Fonts** (`core/config/fontCoverage.ts`, `core/book/bookFonts.ts`): every font knows the profiles it covers; `fontGaps` lists the book's fonts missing a language's letters, the studio offers the nearest covering one ("Switch to …", `withFontSwapped`), the font pickers only offer covering fonts, and the print check blocks on a gap (`font-missing-letters`).
- **The cover** (`core/book/coverLanguages.ts`): the title and subtitle are lines (`coverWordLines`, the lead from the cover itself, the others in `config.languages.coverLines`), translated with the book (the unit `COVER_WORDS`). The other languages show in one box under the lead's title (`cover-languages`, bound spans), kept in step by the cover gate; edits in that box are hand fixes of those lines. The layout picker sets all languages or the lead's only (`config.languages.cover`).
- **The spine** prints "Lead · Second" when that fits at 80% or more of the lead title's size, else the lead title (`spineTitleOf`, decided when the cover renders).
- **The preview** reads in all languages or one (the switch in the reading mode). **The library** shows "DE · EN" under the title.
- **The chat:** `setLanguageLayout` and `moveLine` (a language to a box of its own, or back with the lead, on one page); `setTextSize`/`Color`/`Font`/`Emphasis` take a `language` and then restyle only that language's words; `setTitle`, `setSubtitle` and `editCoverWords` take a `language` for the other languages' cover lines; `checkPrint` includes the language checks.

## Telling the languages apart

- The tone follows the language of each bound paragraph, not the box, so alternating lines in one box get alternating tones. A paragraph the parent styles by hand keeps their style.
- The lead prints in the box's text color (black, or the color measured from the art under it).
- The others print in a **softer tone of that same color**: mixed toward the background so it reads as gray on a light page and as a lighter tone on a dark one, never below a readable contrast (4.5:1 against what is behind it). Optionally italic.
- A **third language** gets its own tone, so no two languages share an ink: the box's color leaned toward rust on a light page (gold on a dark one), as far as the same contrast floor allows (`warmInk`).
- **Colors per language.** The parent can choose a color for any language, the lead included, where they see the words: on the pages, in the text toolbar, which shows one color per language for a box that holds several (`ui/design/LanguageInkFields.tsx`), or in the chat ("make the German text yellow"). The Story tab's chips only show each language's color as a dot. It is stored book-wide in `config.languages.colors` (`core/book/languageColors.ts`) and read by `languageInk` on every page and the cover, so pages laid out later take it too. Choosing it takes the colors set by hand off that language's words, so they change together. A light color is allowed but the parent is told it reads faintly. One Undo step; the page plays a `property` change and the chip's dot eases to the new ink (docs/MOTION.md).
- The chat's suggestion chips offer languages too: "Add a Spanish version" (a language families often pair with the book's main one, `whenCanAddLanguage`), and for a book in several, "What does the French say?", "Put the languages side by side" and "Make the French text blue". The chips turn by one each time the reader writes, so other ideas come round.
- **One ink for the whole book** (`core/book/bookInk.ts`). Every picture is measured where its words sit, but the book settles on one neutral ink (dark, or white when white reads on more pages): every page prints in it, a page where it only just reads gets a soft halo, and a page where it does not gets a plate in the book's one plate style (light plate under dark ink, dark plate under white). When more than a third of the pages would need a plate, every page gets one. A page drawn later can change the decision, and then every page is inked again (`PageDesign.inkFor` holds picture and decision). Since every language's default tone is derived from the lead's ink, they match from page to page too. Words the parent colored themselves are never re-inked.
- While a language is being written, the Book tab shows it on the pages: a violet wash with a steady sweep over each page's words and a pill naming the language, and one coral ring when it lands (`LanguageWriting.tsx`); Edit shows the same as a pill in its bar.
- The order and tone are the same on every page of the book. No flags (a language is not a country); the small tag appears in the editor only, not in print.

## Build order

1. ✅ **Data and safety:** `config.languages`, `config.storyLines`, `spread.lines`, bound spans (`source`), the gate per binding, names per language, soft breaks, `hiddenLines`, adding, removing and making a language the lead as data (`languageEdits.ts`), line-level merge, the invariant check (`yarn check:multi-language`, CI), the `multi-language-books` repo skill. Books in one language unchanged.
   - Left for the steps that build on it: the page editor must keep `source` on spans while the reader types (step 4; a page whose box loses its sources is bound again only when its words still match the lead); adding or removing a language as one Undo step (the change log's whole-book snapshot, step 4); a page with two unbound story boxes is not bound automatically (step 5 seeds bound boxes); covers (step 5).
2. ✅ **Translation:** the style card, rhyme detection for own words, line-by-line translation keyed by line id, all languages in parallel, the checks per language, back-translation on request, cost labels and the admin view (`yarn check:multi-language` runs it against a fake model).
   - Left for the steps that build on it: calling it when a language is added, the lead changes or pages are rewritten (steps 3 and 4: the studio calls `bookTranslateRemote` and applies the result with `withBookTranslation`); keeping "what it says" until a line changes and showing the checks (step 4); the title and subtitle as lines (step 5). The old one-language translation (`setBookLanguage`, `/ai/story-translate`) is unchanged.
3. ✅ **Scope of changes:** the editor and box edit rules, the chat's language-aware edits, hand fixes, renames (`yarn check:multi-language` runs the planner and the runner against a fake model).
   - Left for the steps that build on it: renaming a word-name in the lead asks "Rename the bear in English and French too?" (step 4; today it follows the lead's scope rules); the follow-up's message goes to the chat instead of a toast, and the editor shows "updating" on the languages being rewritten (`useLanguageFollow`, step 4); the chat skills' receipts naming the pages the runner updated (step 4).
4. ✅ **The editor and the chat skills:** the chips (add, remove, make lead, rhyme mode), the checks in plain words, "what it says", the first-time explanation; the new and changed guide skills; the guided-mode row and the remembered pair (`yarn check:multi-language` covers the checks, Undo with words, the remembered pair and typing on a page).
   - Left for the steps that build on it: `setLanguageLayout` and `moveLine`, the style skills aimed at one language, `setTitle`/`setSubtitle`/`editCoverWords` per language, `checkPrint` (step 5, with layouts, covers and print); adding a language to a drawn book (step 5); `checkStory` per language, `goToPage`/`listChanges` that understand languages; a "Show me" link in the first-time explanation; the chat receipt's Undo for the follow-up (today the toast's).
5. ✅ **Pages:** the page plan's word budget, the four layouts and their limits, the softer tone, font coverage, adding a language to a drawn book, overflow fixes, the cover and spine, `lang` in print, PDF and print, the preview switch and library badges (`yarn check:multi-language` covers the layouts, limits, tone, cover, one language's style, fonts and moving a language).
   - Left for later: dragging a single line between boxes in the page editor (`moveLine` moves a whole language on a page); the "split the page" fix; optional italic for the other languages; a nudge to rewrite the other titles when the lead's title changes (today they show as behind, with "Write again"); the `-more` box of facing and main + subtitle is sized by its layout, not by the book-wide fit; text in shapes and bubbles is not bindable; the studio's spine preview shows the lead title only, and the spine's fit is decided when the cover renders, not by the print check.
6. **The first language of a new book** (the order above).
7. ✅ **New lines in any language:** `withLineInserted` and the waiting mark, the gate's started lines, the follow-up from the language a line was started in, the Story tab's new row and "Add a line", the page editor's new paragraph with its language choice, the chat's `addLine`, the print check (`yarn check:multi-language` covers each way a line is started, waiting, retyping, clearing, merging, the late translation and the chat).
   - Left for later: a new verse row inside a paragraph on the page (Enter on the page always starts a paragraph; the Story tab's new line follows the line before's break); splitting one line in two in every language.
