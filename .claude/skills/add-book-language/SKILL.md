---
name: add-book-language
description: What to add and check when a book gets a new content language or region (a new id in BOOK_LANGUAGE_IDS, e.g. sv-SE or es-MX), or when a language's writing rules change - its rhyme and syllable rules, worn rhymes, stock and filler phrases, moral pattern, worn title shapes, metre examples, example passages, common-word list or regional differences. Use whenever touching books-frontend/src/core/config/bookLanguages.ts or books-frontend/src/core/languages/, or when code starts treating one language differently from another (never test a locale string; read the language pack).
---

# Adding a book language

A book language is the language a story is **written in**. It is separate from the Studio's UI language (`core/i18n`, `messages/*.json`): a parent can use the English Studio to make a Polish book. This skill covers the book side only.

Everything the story pipeline knows about writing well in a language lives in **one language pack**: `books-frontend/src/core/languages/<code>.ts`, keyed by the base language (`sv`, not `sv-SE`). The verse check, the word-craft lint, the metres, the example passages, the idea pitch and the verse editor all read it through `languagePack(locale)`. A language without a pack still works (it falls back to the English pack), but its rhymes are judged by English rules and nothing in its own words is linted. `yarn check:languages` fails until the pack exists.

The failure this prevents: a language that is offered in the picker but written with English rules, so a Swedish rhyming book is "fixed" by an editor that hears English rhymes, and a Swedish draft full of stock phrases passes every check.

## 1. The language itself (`core/config/bookLanguages.ts`)

1. Add the id to `BOOK_LANGUAGE_IDS` and a definition to `BOOK_LANGUAGES`: names, `promptInstruction` (written so a model writes natural, regional prose), `storyGreeting`, `samplePhrase` with the language's diacritics, `requiredGlyphs`, `fontProfile` (`extended-latin` when it needs letters beyond Western Latin, as Polish and Turkish do), and `defaultEnabled: false` until the pack is reviewed.
2. `wordCountFactor`: how many words this language needs for what English says in 100 (German 0.88, French 1.15). The age bands' word ranges and targets are English numbers scaled by it. Estimate from a parallel text of children's prose, and say in a comment that it is an estimate.
   `textLengthFactor`: how long the same story runs in print against English, in characters (German 1.22). The page plan counts a page's room for this language with it before the translation exists; too low and two-language pages overflow their box.
3. Run `yarn check:book-fonts`: every font offered for the language must cover `requiredGlyphs`.

## 2. The pack (`core/languages/<code>.ts`)

Copy the closest existing pack (Romance → `es.ts`/`it.ts`/`pt.ts`; Germanic → `de.ts`/`nl.ts`; phonetic syllable-timed → `pl.ts`/`tr.ts`) and register it in `core/languages/index.ts`. Fill every field (`types.ts` documents each):

- `verse.system`: `"accentual"` when verse is measured in beats (English, German, Dutch), `"syllabic"` when it counts syllables (Romance languages, Polish, Turkish). Syllabic languages get a syllable count per metre instead of a beat check.
- `verse.syllables(word)`: one stress digit per syllable. The count must be right (the "uneven lines" check depends on it); the stress pattern matters only for accentual languages.
- `verse.rhymes(a, b)`: return `false` **only** when the spelling proves the words do not rhyme. Where the spelling hides the sound (English without its dictionary, French), return `null` for a mismatch: a wrong `false` sends good verse to the editor. Put shared helpers in a module of their own (as `romance.ts`).
- `verse.wornRhymes`, `verse.rules` (how a full rhyme works in the language, which near-rhymes are not allowed), `craft.stockPhrases` (lowercase substrings), `craft.fillerWords`, `craft.moral` (bounded with look-arounds and the `u` flag, never `\b`, which only knows ASCII), `craft.wornTitles`.
- `metreExamples`: one original line per metre in `story/metres.ts`, written in the language's own sound, never translated.
- `examples`: at least one prose passage each for babies/toddlers, preschool, early readers and older readers, and one verse passage. Original, written in the language (not translated), free of the pack's own stock phrases, sentences within the band's `maxSentenceWords`. Ids start with the code (`sv-`).
- `regions`: only what a region adds (`pt-BR` filler words). A region adds to its language's lists; it never replaces them.
- A common-word list, `functions/data/common-words/<code>.txt.gz`, for the rare-word check (`core/story/wordLevel.ts`): regenerate it with the command in that folder's README (add the code to its list). If the language writes compounds as one word, add it to `COMPOUNDING` in `wordLevel.ts`.
- `review`: `"needs-native-review"` until a native picture-book editor has read the pack; then `"native-reviewed"`. Tell the user which packs still need review.

## 3. Prove it

1. Add rhyme and syllable fixtures for the language to `scripts/languages-invariants.ts` (`RHYMES`, `SYLLABLES`): a few true rhymes, a near-rhyme the language rejects, a false pair, and words whose syllable count is easy to get wrong (diphthongs, hiatus, silent letters).
2. Run `yarn check:languages` (pack shape, examples, the pack's own verse example must pass its own rhyme check, the fixtures), then `yarn check:guide` and `yarn check:story-pace`.
3. If an API key is available, run the story eval on a brief in the new language (`yarn eval:story --case <id>`), and read the stories aloud with a native speaker before enabling the language.

## 4. Rules

- Never branch on a locale string (`locale.startsWith("de")`) in story code. Add a field to the pack and read it. A branch is a language the next one silently misses.
- Prompts stay in English (the models follow English instructions best); only what is about the language itself (`verse.rules`, examples) is language-specific, and every prompt already carries the book language's `promptInstruction`.
- A book can hold up to three of these languages at once. How their words are kept apart and in step on the pages is `.claude/skills/multi-language-books/SKILL.md`; a new language needs nothing there beyond its pack, its common-word list and its fonts covering its letters.
- The Studio's UI language is separate. Adding a UI locale is `messages/<locale>.json` and `node scripts/check-locales.mjs`, not this skill. The chat's own parsing of what a parent types (`core/guide/mentions.ts`, `core/story/editCrafts.ts`) follows the UI languages.
